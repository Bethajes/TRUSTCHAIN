// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

import {ProtocolAccess} from "./ProtocolAccess.sol";
import {IRoleManager, ITradeAgreement} from "./interfaces/IProtocol.sol";

/// @title ProductRegistry
/// @notice Provenance records for product batches: document hashes, inspections and custody hand-overs.
/// @dev A matching document hash proves the file is unchanged since registration. It proves neither that the
///      document was truthful nor that a physical product is the one described.
contract ProductRegistry is ProtocolAccess {
    enum BatchStatus {
        None,
        Active,
        Recalled
    }

    struct Batch {
        address supplier;
        uint64 createdAt;
        BatchStatus status;
        address custodian;
        address pendingCustodian;
        bytes32 agreementId;
        bytes32 productCode;
        bytes32 originCode;
        bytes32 metadataHash;
    }

    struct DocumentRecord {
        address addedBy;
        uint64 addedAt;
        bytes32 docType;
    }

    ITradeAgreement public immutable agreements;

    mapping(bytes32 batchId => Batch) private _batches;
    mapping(bytes32 batchId => mapping(bytes32 docHash => DocumentRecord)) public documents;

    event BatchRegistered(
        bytes32 indexed batchId,
        address indexed supplier,
        bytes32 indexed agreementId,
        string batchRef,
        bytes32 productCode,
        bytes32 originCode,
        bytes32 metadataHash,
        string metadataURI
    );
    event DocumentAdded(
        bytes32 indexed batchId, bytes32 indexed docHash, address indexed addedBy, bytes32 docType, string uri
    );
    event InspectionAttested(
        bytes32 indexed batchId, address indexed inspector, bool passed, bytes32 reportHash, string uri
    );
    event CustodyOffered(bytes32 indexed batchId, address indexed from, address indexed to);
    event CustodyAccepted(bytes32 indexed batchId, address indexed from, address indexed to, bytes32 conditionHash);
    event BatchRecalled(bytes32 indexed batchId, address indexed by, bytes32 reasonHash);

    error BatchExists();
    error BatchNotActive();
    error NotAuthorized();
    error DocumentExists();
    error AgreementMismatch();
    error EmptyValue();

    constructor(IRoleManager roles_, ITradeAgreement agreements_) ProtocolAccess(roles_) {
        if (address(agreements_) == address(0)) revert ZeroAddress();
        agreements = agreements_;
    }

    /// @notice Ids are scoped to chain, contract and supplier, so nobody can squat another supplier's reference.
    function computeBatchId(address supplier, string calldata batchRef) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), supplier, batchRef));
    }

    /// @param agreementId Zero, or an agreement in which the caller is the supplier.
    function registerBatch(
        string calldata batchRef,
        bytes32 agreementId,
        bytes32 productCode,
        bytes32 originCode,
        bytes32 metadataHash,
        string calldata metadataURI
    ) external whenNotPaused returns (bytes32 batchId) {
        if (bytes(batchRef).length == 0 || metadataHash == bytes32(0)) revert EmptyValue();
        if (agreementId != bytes32(0)) {
            (, address supplier) = agreements.parties(agreementId);
            if (supplier != msg.sender) revert AgreementMismatch();
        }
        batchId = computeBatchId(msg.sender, batchRef);
        Batch storage b = _batches[batchId];
        if (b.status != BatchStatus.None) revert BatchExists();
        b.supplier = msg.sender;
        b.createdAt = uint64(block.timestamp);
        b.status = BatchStatus.Active;
        b.custodian = msg.sender;
        b.agreementId = agreementId;
        b.productCode = productCode;
        b.originCode = originCode;
        b.metadataHash = metadataHash;
        emit BatchRegistered(
            batchId, msg.sender, agreementId, batchRef, productCode, originCode, metadataHash, metadataURI
        );
    }

    /// @notice Anchors a document hash. Allowed for the supplier, the current custodian and accredited verifiers.
    function addDocument(bytes32 batchId, bytes32 docHash, bytes32 docType, string calldata uri) external {
        Batch storage b = _requireActive(batchId);
        if (msg.sender != b.supplier && msg.sender != b.custodian && !roles.hasRole(roles.VERIFIER_ROLE(), msg.sender)) revert NotAuthorized();
        if (docHash == bytes32(0)) revert EmptyValue();
        if (documents[batchId][docHash].addedAt != 0) revert DocumentExists();
        documents[batchId][docHash] = DocumentRecord(msg.sender, uint64(block.timestamp), docType);
        emit DocumentAdded(batchId, docHash, msg.sender, docType, uri);
    }

    function attestInspection(bytes32 batchId, bool passed, bytes32 reportHash, string calldata uri)
        external
        onlyProtocolRole(roles.VERIFIER_ROLE())
    {
        Batch storage b = _requireActive(batchId);
        if (msg.sender == b.supplier) revert NotAuthorized();
        if (reportHash == bytes32(0)) revert EmptyValue();
        emit InspectionAttested(batchId, msg.sender, passed, reportHash, uri);
    }

    function offerCustody(bytes32 batchId, address to) external {
        Batch storage b = _requireActive(batchId);
        if (msg.sender != b.custodian) revert NotAuthorized();
        b.pendingCustodian = to;
        emit CustodyOffered(batchId, msg.sender, to);
    }

    /// @notice The receiver confirms the hand-over, so custody cannot be pushed onto someone.
    function acceptCustody(bytes32 batchId, bytes32 conditionHash) external {
        Batch storage b = _requireActive(batchId);
        if (msg.sender != b.pendingCustodian) revert NotAuthorized();
        address from = b.custodian;
        b.custodian = msg.sender;
        b.pendingCustodian = address(0);
        emit CustodyAccepted(batchId, from, msg.sender, conditionHash);
    }

    function recallBatch(bytes32 batchId, bytes32 reasonHash) external {
        Batch storage b = _requireActive(batchId);
        if (msg.sender != b.supplier) revert NotAuthorized();
        b.status = BatchStatus.Recalled;
        emit BatchRecalled(batchId, msg.sender, reasonHash);
    }

    function getBatch(bytes32 batchId) external view returns (Batch memory) {
        return _batches[batchId];
    }

    /// @return recorded True if exactly this file hash was anchored for the batch.
    function verifyDocument(bytes32 batchId, bytes32 docHash)
        external
        view
        returns (bool recorded, address addedBy, uint64 addedAt, bytes32 docType)
    {
        DocumentRecord memory d = documents[batchId][docHash];
        return (d.addedAt != 0, d.addedBy, d.addedAt, d.docType);
    }

    function _requireActive(bytes32 batchId) private view returns (Batch storage b) {
        b = _batches[batchId];
        if (b.status != BatchStatus.Active) revert BatchNotActive();
    }
}
