-- CreateEnum
CREATE TYPE "BusinessType" AS ENUM ('BUYER', 'SUPPLIER', 'BOTH', 'LOGISTICS', 'SERVICE');

-- CreateEnum
CREATE TYPE "VerificationStatus" AS ENUM ('UNVERIFIED', 'PENDING', 'VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ProductCategory" AS ENUM ('COFFEE', 'SESAME', 'TEFF', 'PULSES', 'SPICES', 'OILSEEDS', 'HONEY', 'FLOWERS', 'OTHER');

-- CreateEnum
CREATE TYPE "FileVisibility" AS ENUM ('PUBLIC', 'PRIVATE');

-- CreateEnum
CREATE TYPE "TradeStatus" AS ENUM ('REQUESTED', 'NEGOTIATING', 'AWAITING_SIGNATURES', 'SIGNED', 'AWAITING_FUNDING', 'ACTIVE', 'DISPUTED', 'COMPLETED', 'REFUNDED', 'SETTLED', 'CANCELLED', 'DECLINED');

-- CreateEnum
CREATE TYPE "OfferStatus" AS ENUM ('OPEN', 'ACCEPTED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "PartyRole" AS ENUM ('BUYER', 'SUPPLIER', 'ATTESTOR', 'ARBITRATOR');

-- CreateEnum
CREATE TYPE "MilestoneStatus" AS ENUM ('PENDING', 'PASSED', 'FAILED');

-- CreateEnum
CREATE TYPE "EscrowStatus" AS ENUM ('NONE', 'ACTIVE', 'DISPUTED', 'COMPLETED', 'REFUNDED', 'SETTLED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EscrowTxKind" AS ENUM ('DEPOSIT', 'RELEASE', 'SETTLEMENT', 'REFUND', 'WITHDRAWAL');

-- CreateEnum
CREATE TYPE "BatchStatus" AS ENUM ('ACTIVE', 'RECALLED');

-- CreateEnum
CREATE TYPE "AttestationSubject" AS ENUM ('MILESTONE', 'BATCH');

-- CreateEnum
CREATE TYPE "ShipmentStatus" AS ENUM ('PLANNED', 'IN_TRANSIT', 'AT_CUSTOMS', 'DELIVERED');

-- CreateEnum
CREATE TYPE "DisputeStatus" AS ENUM ('OPEN', 'DECIDED', 'EXECUTED', 'TIMED_OUT', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "TxStatus" AS ENUM ('PENDING', 'CONFIRMED', 'FAILED', 'DROPPED');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "address" TEXT NOT NULL,
    "displayName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthNonce" (
    "nonce" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuthNonce_pkey" PRIMARY KEY ("nonce")
);

-- CreateTable
CREATE TABLE "Business" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "BusinessType" NOT NULL,
    "country" CHAR(2) NOT NULL,
    "city" TEXT,
    "description" TEXT NOT NULL DEFAULT '',
    "website" TEXT,
    "registrationNumber" TEXT,
    "contactEmail" TEXT,
    "status" "VerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Business_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessVerification" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "status" "VerificationStatus" NOT NULL DEFAULT 'PENDING',
    "fileId" UUID NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "reviewerId" UUID,
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "BusinessVerification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" UUID NOT NULL,
    "businessId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "category" "ProductCategory" NOT NULL,
    "description" TEXT NOT NULL,
    "productCode" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "originCode" TEXT NOT NULL,
    "grade" TEXT,
    "unit" TEXT NOT NULL DEFAULT 'kg',
    "pricePerUnit" DECIMAL(39,0) NOT NULL,
    "minQuantity" DECIMAL(20,3) NOT NULL,
    "available" DECIMAL(20,3) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoredFile" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "contentHash" TEXT NOT NULL,
    "cid" TEXT,
    "visibility" "FileVisibility" NOT NULL,
    "tradeId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StoredFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TradeAgreement" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "productId" UUID NOT NULL,
    "buyerId" UUID NOT NULL,
    "supplierId" UUID NOT NULL,
    "status" "TradeStatus" NOT NULL DEFAULT 'REQUESTED',
    "quantity" DECIMAL(20,3) NOT NULL,
    "unit" TEXT NOT NULL,
    "message" TEXT NOT NULL DEFAULT '',
    "agreementId" TEXT,
    "signedTerms" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TradeAgreement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TradeOffer" (
    "id" UUID NOT NULL,
    "tradeId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "proposedById" UUID NOT NULL,
    "status" "OfferStatus" NOT NULL DEFAULT 'OPEN',
    "terms" JSONB NOT NULL,
    "message" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TradeOffer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TradeParty" (
    "tradeId" UUID NOT NULL,
    "address" TEXT NOT NULL,
    "role" "PartyRole" NOT NULL,
    "userId" UUID,
    "signature" TEXT,
    "signedAt" TIMESTAMP(3),

    CONSTRAINT "TradeParty_pkey" PRIMARY KEY ("tradeId","address","role")
);

-- CreateTable
CREATE TABLE "TradeMilestone" (
    "tradeId" UUID NOT NULL,
    "index" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "attestor" TEXT NOT NULL,
    "amount" DECIMAL(39,0) NOT NULL,
    "deadline" TIMESTAMP(3) NOT NULL,
    "status" "MilestoneStatus" NOT NULL DEFAULT 'PENDING',
    "attestedAt" TIMESTAMP(3),
    "evidenceHash" TEXT,
    "attestTxHash" TEXT,
    "releasedAt" TIMESTAMP(3),

    CONSTRAINT "TradeMilestone_pkey" PRIMARY KEY ("tradeId","index")
);

-- CreateTable
CREATE TABLE "Escrow" (
    "agreementId" TEXT NOT NULL,
    "tradeId" UUID,
    "buyer" TEXT NOT NULL,
    "supplier" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "totalAmount" DECIMAL(39,0) NOT NULL,
    "locked" DECIMAL(39,0) NOT NULL DEFAULT 0,
    "paidToSupplier" DECIMAL(39,0) NOT NULL DEFAULT 0,
    "refundedToBuyer" DECIMAL(39,0) NOT NULL DEFAULT 0,
    "fees" DECIMAL(39,0) NOT NULL DEFAULT 0,
    "status" "EscrowStatus" NOT NULL DEFAULT 'NONE',
    "offerBy" TEXT,
    "offerAmount" DECIMAL(39,0),
    "createdAt" TIMESTAMP(3) NOT NULL,
    "fundedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "Escrow_pkey" PRIMARY KEY ("agreementId")
);

-- CreateTable
CREATE TABLE "EscrowTransaction" (
    "id" TEXT NOT NULL,
    "agreementId" TEXT,
    "kind" "EscrowTxKind" NOT NULL,
    "account" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "amount" DECIMAL(39,0) NOT NULL,
    "milestoneIndex" INTEGER,
    "txHash" TEXT NOT NULL,
    "blockNumber" BIGINT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EscrowTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductBatch" (
    "batchId" TEXT NOT NULL,
    "batchRef" TEXT NOT NULL,
    "supplier" TEXT NOT NULL,
    "agreementId" TEXT,
    "productCode" TEXT NOT NULL,
    "originCode" TEXT NOT NULL,
    "metadataHash" TEXT NOT NULL,
    "metadataUri" TEXT NOT NULL,
    "custodian" TEXT NOT NULL,
    "offeredTo" TEXT,
    "status" "BatchStatus" NOT NULL DEFAULT 'ACTIVE',
    "txHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductBatch_pkey" PRIMARY KEY ("batchId")
);

-- CreateTable
CREATE TABLE "ProductDocument" (
    "batchId" TEXT NOT NULL,
    "docHash" TEXT NOT NULL,
    "docType" TEXT NOT NULL,
    "uri" TEXT NOT NULL,
    "addedBy" TEXT NOT NULL,
    "txHash" TEXT NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductDocument_pkey" PRIMARY KEY ("batchId","docHash")
);

-- CreateTable
CREATE TABLE "CustodyTransfer" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "from" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "conditionHash" TEXT NOT NULL,
    "txHash" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustodyTransfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationAttestation" (
    "id" TEXT NOT NULL,
    "subject" "AttestationSubject" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "milestoneIndex" INTEGER,
    "attestor" TEXT NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "evidenceHash" TEXT NOT NULL,
    "uri" TEXT,
    "txHash" TEXT NOT NULL,
    "attestedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VerificationAttestation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Shipment" (
    "id" UUID NOT NULL,
    "tradeId" UUID NOT NULL,
    "carrier" TEXT NOT NULL,
    "trackingRef" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "status" "ShipmentStatus" NOT NULL DEFAULT 'PLANNED',
    "eta" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Shipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShipmentEvent" (
    "id" UUID NOT NULL,
    "shipmentId" UUID NOT NULL,
    "status" "ShipmentStatus" NOT NULL,
    "location" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "reportedBy" TEXT NOT NULL,
    "fileId" UUID,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShipmentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Dispute" (
    "agreementId" TEXT NOT NULL,
    "openedBy" TEXT NOT NULL,
    "status" "DisputeStatus" NOT NULL DEFAULT 'OPEN',
    "round" INTEGER NOT NULL DEFAULT 1,
    "arbitrator" TEXT,
    "supplierBps" INTEGER,
    "decisionHash" TEXT,
    "openedAt" TIMESTAMP(3) NOT NULL,
    "assignedAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "Dispute_pkey" PRIMARY KEY ("agreementId")
);

-- CreateTable
CREATE TABLE "DisputeEvidence" (
    "id" TEXT NOT NULL,
    "agreementId" TEXT NOT NULL,
    "submittedBy" TEXT NOT NULL,
    "evidenceHash" TEXT NOT NULL,
    "uri" TEXT NOT NULL,
    "txHash" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DisputeEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoleGrant" (
    "role" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RoleGrant_pkey" PRIMARY KEY ("role","address")
);

-- CreateTable
CREATE TABLE "Arbitrator" (
    "address" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL,
    "assigned" INTEGER NOT NULL DEFAULT 0,
    "decided" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Arbitrator_pkey" PRIMARY KEY ("address")
);

-- CreateTable
CREATE TABLE "ReputationRecord" (
    "address" TEXT NOT NULL,
    "completed" INTEGER NOT NULL DEFAULT 0,
    "refunded" INTEGER NOT NULL DEFAULT 0,
    "settled" INTEGER NOT NULL DEFAULT 0,
    "cancelled" INTEGER NOT NULL DEFAULT 0,
    "uniqueCounterparties" INTEGER NOT NULL DEFAULT 0,
    "ratingCount" INTEGER NOT NULL DEFAULT 0,
    "ratingSum" INTEGER NOT NULL DEFAULT 0,
    "volume" DECIMAL(39,0) NOT NULL DEFAULT 0,

    CONSTRAINT "ReputationRecord_pkey" PRIMARY KEY ("address")
);

-- CreateTable
CREATE TABLE "Rating" (
    "id" TEXT NOT NULL,
    "agreementId" TEXT NOT NULL,
    "rater" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "commentHash" TEXT NOT NULL,
    "txHash" TEXT NOT NULL,
    "ratedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Rating_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BlockchainEvent" (
    "id" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "contract" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "args" JSONB NOT NULL,
    "txHash" TEXT NOT NULL,
    "logIndex" INTEGER NOT NULL,
    "blockNumber" BIGINT NOT NULL,
    "blockHash" TEXT NOT NULL,
    "blockTime" TIMESTAMP(3) NOT NULL,
    "projectedAt" TIMESTAMP(3),

    CONSTRAINT "BlockchainEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IndexedBlock" (
    "chainId" INTEGER NOT NULL,
    "number" BIGINT NOT NULL,
    "hash" TEXT NOT NULL,

    CONSTRAINT "IndexedBlock_pkey" PRIMARY KEY ("chainId","number")
);

-- CreateTable
CREATE TABLE "SubmittedTransaction" (
    "hash" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "tradeId" UUID,
    "status" "TxStatus" NOT NULL DEFAULT 'PENDING',
    "blockNumber" BIGINT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "SubmittedTransaction_pkey" PRIMARY KEY ("hash")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "link" TEXT,
    "dedupeKey" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" BIGSERIAL NOT NULL,
    "actor" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT,
    "entityId" TEXT,
    "detail" JSONB,
    "ip" TEXT,
    "requestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdempotencyKey" (
    "userId" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "statusCode" INTEGER,
    "response" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IdempotencyKey_pkey" PRIMARY KEY ("userId","key")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_address_key" ON "User"("address");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE INDEX "AuthNonce_expiresAt_idx" ON "AuthNonce"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Business_ownerId_key" ON "Business"("ownerId");

-- CreateIndex
CREATE INDEX "Business_type_status_idx" ON "Business"("type", "status");

-- CreateIndex
CREATE INDEX "Business_name_idx" ON "Business"("name");

-- CreateIndex
CREATE INDEX "BusinessVerification_status_createdAt_idx" ON "BusinessVerification"("status", "createdAt");

-- CreateIndex
CREATE INDEX "BusinessVerification_businessId_idx" ON "BusinessVerification"("businessId");

-- CreateIndex
CREATE INDEX "Product_active_category_createdAt_idx" ON "Product"("active", "category", "createdAt");

-- CreateIndex
CREATE INDEX "Product_businessId_idx" ON "Product"("businessId");

-- CreateIndex
CREATE INDEX "StoredFile_contentHash_idx" ON "StoredFile"("contentHash");

-- CreateIndex
CREATE INDEX "StoredFile_tradeId_idx" ON "StoredFile"("tradeId");

-- CreateIndex
CREATE INDEX "StoredFile_ownerId_idx" ON "StoredFile"("ownerId");

-- CreateIndex
CREATE INDEX "StoredFile_cid_idx" ON "StoredFile"("cid");

-- CreateIndex
CREATE UNIQUE INDEX "TradeAgreement_reference_key" ON "TradeAgreement"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "TradeAgreement_agreementId_key" ON "TradeAgreement"("agreementId");

-- CreateIndex
CREATE INDEX "TradeAgreement_buyerId_status_createdAt_idx" ON "TradeAgreement"("buyerId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "TradeAgreement_supplierId_status_createdAt_idx" ON "TradeAgreement"("supplierId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "TradeOffer_tradeId_version_key" ON "TradeOffer"("tradeId", "version");

-- CreateIndex
CREATE INDEX "TradeParty_address_idx" ON "TradeParty"("address");

-- CreateIndex
CREATE INDEX "TradeMilestone_attestor_status_deadline_idx" ON "TradeMilestone"("attestor", "status", "deadline");

-- CreateIndex
CREATE UNIQUE INDEX "Escrow_tradeId_key" ON "Escrow"("tradeId");

-- CreateIndex
CREATE INDEX "Escrow_buyer_idx" ON "Escrow"("buyer");

-- CreateIndex
CREATE INDEX "Escrow_supplier_idx" ON "Escrow"("supplier");

-- CreateIndex
CREATE INDEX "Escrow_status_idx" ON "Escrow"("status");

-- CreateIndex
CREATE INDEX "EscrowTransaction_account_blockNumber_idx" ON "EscrowTransaction"("account", "blockNumber");

-- CreateIndex
CREATE INDEX "EscrowTransaction_agreementId_idx" ON "EscrowTransaction"("agreementId");

-- CreateIndex
CREATE INDEX "ProductBatch_supplier_createdAt_idx" ON "ProductBatch"("supplier", "createdAt");

-- CreateIndex
CREATE INDEX "ProductBatch_agreementId_idx" ON "ProductBatch"("agreementId");

-- CreateIndex
CREATE INDEX "CustodyTransfer_batchId_occurredAt_idx" ON "CustodyTransfer"("batchId", "occurredAt");

-- CreateIndex
CREATE INDEX "VerificationAttestation_subject_subjectId_idx" ON "VerificationAttestation"("subject", "subjectId");

-- CreateIndex
CREATE INDEX "VerificationAttestation_attestor_attestedAt_idx" ON "VerificationAttestation"("attestor", "attestedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Shipment_tradeId_key" ON "Shipment"("tradeId");

-- CreateIndex
CREATE INDEX "ShipmentEvent_shipmentId_occurredAt_idx" ON "ShipmentEvent"("shipmentId", "occurredAt");

-- CreateIndex
CREATE INDEX "Dispute_arbitrator_status_idx" ON "Dispute"("arbitrator", "status");

-- CreateIndex
CREATE INDEX "Dispute_status_openedAt_idx" ON "Dispute"("status", "openedAt");

-- CreateIndex
CREATE INDEX "DisputeEvidence_agreementId_idx" ON "DisputeEvidence"("agreementId");

-- CreateIndex
CREATE INDEX "RoleGrant_address_idx" ON "RoleGrant"("address");

-- CreateIndex
CREATE INDEX "Rating_subject_ratedAt_idx" ON "Rating"("subject", "ratedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Rating_agreementId_rater_key" ON "Rating"("agreementId", "rater");

-- CreateIndex
CREATE INDEX "BlockchainEvent_chainId_projectedAt_blockNumber_logIndex_idx" ON "BlockchainEvent"("chainId", "projectedAt", "blockNumber", "logIndex");

-- CreateIndex
CREATE UNIQUE INDEX "BlockchainEvent_chainId_txHash_logIndex_key" ON "BlockchainEvent"("chainId", "txHash", "logIndex");

-- CreateIndex
CREATE INDEX "SubmittedTransaction_userId_createdAt_idx" ON "SubmittedTransaction"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "SubmittedTransaction_status_createdAt_idx" ON "SubmittedTransaction"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_createdAt_idx" ON "Notification"("userId", "readAt", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_userId_dedupeKey_key" ON "Notification"("userId", "dedupeKey");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_actor_createdAt_idx" ON "AuditLog"("actor", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_entity_entityId_idx" ON "AuditLog"("entity", "entityId");

-- CreateIndex
CREATE INDEX "IdempotencyKey_createdAt_idx" ON "IdempotencyKey"("createdAt");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Business" ADD CONSTRAINT "Business_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessVerification" ADD CONSTRAINT "BusinessVerification_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessVerification" ADD CONSTRAINT "BusinessVerification_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "StoredFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoredFile" ADD CONSTRAINT "StoredFile_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoredFile" ADD CONSTRAINT "StoredFile_tradeId_fkey" FOREIGN KEY ("tradeId") REFERENCES "TradeAgreement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TradeAgreement" ADD CONSTRAINT "TradeAgreement_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TradeAgreement" ADD CONSTRAINT "TradeAgreement_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TradeAgreement" ADD CONSTRAINT "TradeAgreement_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TradeOffer" ADD CONSTRAINT "TradeOffer_tradeId_fkey" FOREIGN KEY ("tradeId") REFERENCES "TradeAgreement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TradeOffer" ADD CONSTRAINT "TradeOffer_proposedById_fkey" FOREIGN KEY ("proposedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TradeParty" ADD CONSTRAINT "TradeParty_tradeId_fkey" FOREIGN KEY ("tradeId") REFERENCES "TradeAgreement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TradeParty" ADD CONSTRAINT "TradeParty_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TradeMilestone" ADD CONSTRAINT "TradeMilestone_tradeId_fkey" FOREIGN KEY ("tradeId") REFERENCES "TradeAgreement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Escrow" ADD CONSTRAINT "Escrow_tradeId_fkey" FOREIGN KEY ("tradeId") REFERENCES "TradeAgreement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EscrowTransaction" ADD CONSTRAINT "EscrowTransaction_agreementId_fkey" FOREIGN KEY ("agreementId") REFERENCES "Escrow"("agreementId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductDocument" ADD CONSTRAINT "ProductDocument_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ProductBatch"("batchId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustodyTransfer" ADD CONSTRAINT "CustodyTransfer_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ProductBatch"("batchId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_tradeId_fkey" FOREIGN KEY ("tradeId") REFERENCES "TradeAgreement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentEvent" ADD CONSTRAINT "ShipmentEvent_shipmentId_fkey" FOREIGN KEY ("shipmentId") REFERENCES "Shipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShipmentEvent" ADD CONSTRAINT "ShipmentEvent_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "StoredFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dispute" ADD CONSTRAINT "Dispute_agreementId_fkey" FOREIGN KEY ("agreementId") REFERENCES "Escrow"("agreementId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DisputeEvidence" ADD CONSTRAINT "DisputeEvidence_agreementId_fkey" FOREIGN KEY ("agreementId") REFERENCES "Dispute"("agreementId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubmittedTransaction" ADD CONSTRAINT "SubmittedTransaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
