// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ProtocolAccess} from "./ProtocolAccess.sol";
import {EscrowStatus, MilestoneStatus} from "./Types.sol";
import {
    IRoleManager,
    IPaymentTokenRegistry,
    IFeeManager,
    ITradeAgreement,
    ITradeEscrow,
    IReputationRegistry
} from "./interfaces/IProtocol.sol";

/// @title TradeEscrow
/// @notice Holds the buyer's deposit and settles it by milestone, refund, mutual settlement or dispute decision.
/// @dev Settlement credits balances; recipients withdraw them (pull payments). One blocked recipient therefore
///      cannot stop the other party's settlement. Solvency invariant, for every token:
///      balanceOf(this) >= liabilities[token] == sum(locked) + sum(claimable).
contract TradeEscrow is ProtocolAccess, ReentrancyGuard, ITradeEscrow {
    using SafeERC20 for IERC20;

    struct Escrow {
        EscrowStatus status;
        uint8 nextRelease;
        uint128 locked;
        uint128 paidToSupplier;
    }

    struct SettlementOffer {
        address proposer;
        uint128 supplierAmount;
        uint128 lockedAtOffer;
    }

    uint256 private constant BPS = 10_000;
    /// @notice Time after expiry or a failed milestone in which the supplier can still open a dispute.
    uint64 public constant REFUND_GRACE = 7 days;

    ITradeAgreement public immutable agreements;
    IPaymentTokenRegistry public immutable tokens;
    IFeeManager public immutable fees;
    IReputationRegistry public immutable reputation;
    address public immutable disputes;

    mapping(bytes32 id => Escrow) private _escrows;
    mapping(bytes32 id => SettlementOffer) public settlementOffers;
    mapping(address token => mapping(address account => uint256)) public claimable;
    mapping(address token => uint256) public liabilities;

    event EscrowFunded(bytes32 indexed id, address indexed buyer, address indexed token, uint128 amount);
    event MilestoneReleased(bytes32 indexed id, uint256 indexed index, uint128 gross, uint128 fee);
    event EscrowDisputed(bytes32 indexed id);
    event SettlementOffered(bytes32 indexed id, address indexed proposer, uint128 supplierAmount);
    event EscrowClosed(bytes32 indexed id, EscrowStatus status, uint128 toSupplier, uint128 fee, uint128 toBuyer);
    event Withdrawn(address indexed token, address indexed account, address indexed to, uint256 amount);

    error InvalidStatus(EscrowStatus current);
    error NotParty();
    error NotBuyer();
    error OnlyDisputes();
    error FundingDeadlinePassed();
    error TokenNotSupported();
    error UnexpectedTokenBehaviour();
    error NothingToRelease();
    error RefundNotAvailable(uint256 availableAt);
    error InvalidAmount();
    error OfferMismatch();
    error NothingToWithdraw();

    constructor(
        IRoleManager roles_,
        ITradeAgreement agreements_,
        IPaymentTokenRegistry tokens_,
        IFeeManager fees_,
        IReputationRegistry reputation_,
        address disputes_
    ) ProtocolAccess(roles_) {
        if (
            address(agreements_) == address(0) || address(tokens_) == address(0) || address(fees_) == address(0)
                || address(reputation_) == address(0) || disputes_ == address(0)
        ) revert ZeroAddress();
        agreements = agreements_;
        tokens = tokens_;
        fees = fees_;
        reputation = reputation_;
        disputes = disputes_;
    }

    modifier onlyDisputes() {
        if (msg.sender != disputes) revert OnlyDisputes();
        _;
    }

    // ----------------------------------------------------------------- funding

    /// @notice Buyer deposits the full agreed amount.
    function fund(bytes32 id) external nonReentrant whenNotPaused {
        _fund(id);
    }

    /// @notice Permit and deposit in one transaction.
    function fundWithPermit(bytes32 id, uint256 deadline, uint8 v, bytes32 r, bytes32 s)
        external
        nonReentrant
        whenNotPaused
    {
        ITradeAgreement.Agreement memory a = agreements.getAgreement(id);
        // A front-run permit reverts here although the allowance is set, so the transfer below decides.
        try IERC20Permit(a.token).permit(msg.sender, address(this), a.totalAmount, deadline, v, r, s) {} catch {}
        _fund(id);
    }

    function _fund(bytes32 id) private {
        ITradeAgreement.Agreement memory a = agreements.getAgreement(id);
        if (msg.sender != a.buyer) revert NotBuyer();
        Escrow storage e = _escrows[id];
        if (e.status != EscrowStatus.None) revert InvalidStatus(e.status);
        if (block.timestamp > a.fundingDeadline) revert FundingDeadlinePassed();
        if (!tokens.isSupported(a.token)) revert TokenNotSupported();

        e.status = EscrowStatus.Active;
        e.locked = a.totalAmount;
        liabilities[a.token] += a.totalAmount;
        emit EscrowFunded(id, a.buyer, a.token, a.totalAmount);

        IERC20 token = IERC20(a.token);
        uint256 balanceBefore = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), a.totalAmount);
        // Rejects fee-on-transfer and other tokens that do not deliver the exact amount.
        if (token.balanceOf(address(this)) != balanceBefore + a.totalAmount) revert UnexpectedTokenBehaviour();
    }

    /// @notice Either party can cancel an agreement that has not been funded.
    function cancelUnfunded(bytes32 id) external {
        (address buyer, address supplier) = _requireParty(id);
        Escrow storage e = _escrows[id];
        if (e.status != EscrowStatus.None) revert InvalidStatus(e.status);
        e.status = EscrowStatus.Cancelled;
        emit EscrowClosed(id, EscrowStatus.Cancelled, 0, 0, 0);
        reputation.recordOutcome(id, buyer, supplier, address(0), 0, EscrowStatus.Cancelled);
    }

    // -------------------------------------------------------------- settlement

    /// @notice Releases every passed milestone whose challenge period is over. Anyone may call.
    function release(bytes32 id) external nonReentrant whenNotPaused {
        Escrow storage e = _escrows[id];
        if (e.status != EscrowStatus.Active) revert InvalidStatus(e.status);
        ITradeAgreement.Agreement memory a = agreements.getAgreement(id);
        uint256 index = e.nextRelease;
        uint256 first = index;
        while (index < a.nextMilestone && _releasable(id, index, a)) {
            _releaseMilestone(id, index, a, e);
            ++index;
        }
        if (index == first) revert NothingToRelease();
        // forge-lint: disable-next-line(unsafe-typecast)
        e.nextRelease = uint8(index);
        if (e.locked == 0) _close(id, a, e, EscrowStatus.Completed, 0, 0);
    }

    function _releasable(bytes32 id, uint256 index, ITradeAgreement.Agreement memory a) private view returns (bool) {
        ITradeAgreement.MilestoneState memory m = agreements.getMilestone(id, index);
        if (m.status != MilestoneStatus.Passed) return false;
        // The challenge period protects the buyer, so the buyer's own confirmation does not wait for it.
        return m.attestedBy == a.buyer || block.timestamp >= uint256(m.attestedAt) + a.challengePeriod;
    }

    function _releaseMilestone(bytes32 id, uint256 index, ITradeAgreement.Agreement memory a, Escrow storage e)
        private
    {
        uint128 gross = agreements.getMilestone(id, index).terms.amount;
        if (gross == 0) return;
        e.locked -= gross;
        uint128 fee = _paySupplier(a, e, gross);
        emit MilestoneReleased(id, index, gross, fee);
    }

    /// @notice Closes an expired agreement, or one with a failed milestone, once the grace period is over.
    ///         Passed milestones still go to the supplier; the rest returns to the buyer. Anyone may call.
    function refund(bytes32 id) external nonReentrant whenNotPaused {
        Escrow storage e = _escrows[id];
        if (e.status != EscrowStatus.Active) revert InvalidStatus(e.status);
        ITradeAgreement.Agreement memory a = agreements.getAgreement(id);
        uint256 availableAt = refundAvailableAt(id);
        if (block.timestamp <= availableAt) revert RefundNotAvailable(availableAt);
        _settleStatusQuo(id, a, e);
    }

    function refundAvailableAt(bytes32 id) public view returns (uint256) {
        ITradeAgreement.Agreement memory a = agreements.getAgreement(id);
        uint256 start = a.finalDeadline;
        if (a.failedAt != 0 && a.failedAt < start) start = a.failedAt;
        return start + REFUND_GRACE;
    }

    function _settleStatusQuo(bytes32 id, ITradeAgreement.Agreement memory a, Escrow storage e) private {
        uint128 earned;
        for (uint256 i = e.nextRelease; i < a.nextMilestone; ++i) {
            earned += agreements.getMilestone(id, i).terms.amount;
        }
        uint128 toBuyer = e.locked - earned;
        _close(id, a, e, toBuyer == 0 ? EscrowStatus.Completed : EscrowStatus.Refunded, earned, toBuyer);
    }

    // ------------------------------------------------------- mutual settlement

    /// @notice Offers to end the trade by paying `supplierAmount` of the locked funds to the supplier.
    function offerSettlement(bytes32 id, uint128 supplierAmount) external {
        _requireParty(id);
        Escrow storage e = _requireOpen(id);
        if (supplierAmount > e.locked) revert InvalidAmount();
        settlementOffers[id] = SettlementOffer(msg.sender, supplierAmount, e.locked);
        emit SettlementOffered(id, msg.sender, supplierAmount);
    }

    /// @notice Accepts the counterparty's offer. `supplierAmount` must match, so a swapped offer cannot be accepted.
    function acceptSettlement(bytes32 id, uint128 supplierAmount) external nonReentrant whenNotPaused {
        _requireParty(id);
        Escrow storage e = _requireOpen(id);
        SettlementOffer memory offer = settlementOffers[id];
        if (
            offer.proposer == address(0) || offer.proposer == msg.sender || offer.supplierAmount != supplierAmount
                || offer.lockedAtOffer != e.locked
        ) revert OfferMismatch();
        _close(id, agreements.getAgreement(id), e, EscrowStatus.Settled, supplierAmount, e.locked - supplierAmount);
    }

    // ---------------------------------------------------------------- disputes

    function lockForDispute(bytes32 id) external onlyDisputes {
        Escrow storage e = _escrows[id];
        if (e.status != EscrowStatus.Active) revert InvalidStatus(e.status);
        e.status = EscrowStatus.Disputed;
        emit EscrowDisputed(id);
    }

    function settleDispute(bytes32 id, uint16 supplierBps) external onlyDisputes nonReentrant whenNotPaused {
        Escrow storage e = _requireDisputed(id);
        if (supplierBps > BPS) revert InvalidAmount();
        // Result is at most e.locked, a uint128.
        // forge-lint: disable-next-line(unsafe-typecast)
        uint128 toSupplier = uint128(Math.mulDiv(e.locked, supplierBps, BPS));
        _close(id, agreements.getAgreement(id), e, EscrowStatus.Settled, toSupplier, e.locked - toSupplier);
    }

    /// @notice Used when arbitration timed out: settles by the milestones already passed.
    function settleStatusQuo(bytes32 id) external onlyDisputes nonReentrant whenNotPaused {
        _settleStatusQuo(id, agreements.getAgreement(id), _requireDisputed(id));
    }

    // -------------------------------------------------------------- withdrawal

    /// @notice Withdraws the caller's credited balance to any address. Works while paused.
    function withdraw(address token, address to) external nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        _withdraw(token, msg.sender, to);
    }

    /// @notice Pushes an account's credited balance to that account. Anyone may pay the gas.
    function withdrawFor(address token, address account) external nonReentrant {
        _withdraw(token, account, account);
    }

    function _withdraw(address token, address account, address to) private {
        uint256 amount = claimable[token][account];
        if (amount == 0) revert NothingToWithdraw();
        claimable[token][account] = 0;
        liabilities[token] -= amount;
        emit Withdrawn(token, account, to, amount);
        IERC20(token).safeTransfer(to, amount);
    }

    // ---------------------------------------------------------------- internal

    /// @dev Pays out everything still locked and records the outcome. `toSupplier + toBuyer` must equal `locked`.
    function _close(
        bytes32 id,
        ITradeAgreement.Agreement memory a,
        Escrow storage e,
        EscrowStatus status,
        uint128 toSupplier,
        uint128 toBuyer
    ) private {
        assert(toSupplier + toBuyer == e.locked);
        e.locked = 0;
        e.status = status;
        uint128 fee = toSupplier == 0 ? 0 : _paySupplier(a, e, toSupplier);
        if (toBuyer != 0) claimable[a.token][a.buyer] += toBuyer;
        emit EscrowClosed(id, status, toSupplier, fee, toBuyer);
        reputation.recordOutcome(id, a.buyer, a.supplier, a.token, e.paidToSupplier, status);
    }

    /// @dev Credits `gross` minus the fee to the supplier. `gross` must already be removed from `locked`.
    function _paySupplier(ITradeAgreement.Agreement memory a, Escrow storage e, uint128 gross)
        private
        returns (uint128 fee)
    {
        // feeBps is capped at 200, so the result fits in uint128.
        // forge-lint: disable-next-line(unsafe-typecast)
        fee = uint128((uint256(gross) * a.feeBps) / BPS);
        e.paidToSupplier += gross;
        claimable[a.token][a.supplier] += gross - fee;
        if (fee != 0) claimable[a.token][fees.feeRecipient()] += fee;
    }

    function _requireParty(bytes32 id) private view returns (address buyer, address supplier) {
        (buyer, supplier) = agreements.parties(id);
        if (msg.sender != buyer && msg.sender != supplier) revert NotParty();
    }

    function _requireOpen(bytes32 id) private view returns (Escrow storage e) {
        e = _escrows[id];
        if (e.status != EscrowStatus.Active && e.status != EscrowStatus.Disputed) revert InvalidStatus(e.status);
    }

    function _requireDisputed(bytes32 id) private view returns (Escrow storage e) {
        e = _escrows[id];
        if (e.status != EscrowStatus.Disputed) revert InvalidStatus(e.status);
    }

    // ------------------------------------------------------------------- views

    function getEscrow(bytes32 id) external view returns (Escrow memory) {
        return _escrows[id];
    }

    function statusOf(bytes32 id) external view returns (EscrowStatus) {
        return _escrows[id].status;
    }
}
