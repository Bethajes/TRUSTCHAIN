export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: { field: string; message: string }[],
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const isForm = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      headers: { ...(body !== undefined && !isForm ? { 'content-type': 'application/json' } : {}), ...headers },
      body: isForm ? body : body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'You appear to be offline. Check your connection and try again.');
  }
  const text = await res.text();
  let data: { message?: string; details?: unknown } | null = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError(res.status, 'The service is not responding correctly. Try again shortly.');
  }
  if (!res.ok) {
    const details = Array.isArray(data?.details) && typeof data.details[0] === 'object' ? data.details : undefined;
    throw new ApiError(res.status, data?.message ?? 'The request failed.', details);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body: unknown = {}, idempotencyKey?: string) =>
    request<T>('POST', path, body, idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  delete: <T>(path: string) => request<T>('DELETE', path),
};

export function uploadFile(file: File, visibility: 'PUBLIC' | 'PRIVATE', tradeId?: string) {
  const form = new FormData();
  form.set('visibility', visibility);
  if (tradeId) form.set('tradeId', tradeId);
  form.set('file', file);
  return api.post<StoredFile>('/files', form);
}

export function query(params: Record<string, string | number | undefined | null>) {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return entries.length ? `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)]))}` : '';
}

// ----------------------------------------------------------------------- types
type Hex = `0x${string}`;

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
export interface AppConfig {
  chainId: number;
  confirmations: number;
  feeBps: number;
  token: { address: Hex; symbol: string; decimals: number };
  settlementToken: Hex;
  roleManager: Hex;
  tradeAgreement: Hex;
  tradeEscrow: Hex;
  reputationRegistry: Hex;
  disputeResolution: Hex;
  productRegistry: Hex;
}
export type VerificationStatus = 'UNVERIFIED' | 'PENDING' | 'VERIFIED' | 'REJECTED';
export interface Business {
  id: string;
  name: string;
  type: 'BUYER' | 'SUPPLIER' | 'BOTH' | 'LOGISTICS' | 'SERVICE';
  country: string;
  city: string | null;
  description: string;
  website: string | null;
  status: VerificationStatus;
  createdAt: string;
  owner: { address: Hex };
  registrationNumber?: string | null;
  contactEmail?: string | null;
}
export interface Me {
  id: string;
  address: Hex;
  displayName: string | null;
  roles: string[];
  business: Omit<Business, 'owner'> | null;
}
export interface Reputation {
  address: string;
  completed: number;
  refunded: number;
  settled: number;
  cancelled: number;
  uniqueCounterparties: number;
  ratingCount: number;
  averageRating: number | null;
  completionRate: number | null;
  volume: string;
}
export interface Product {
  id: string;
  name: string;
  category: string;
  description: string;
  productCode: string;
  origin: string;
  originCode: string;
  grade: string | null;
  unit: string;
  pricePerUnit: string;
  minQuantity: string;
  available: string;
  active: boolean;
  business: Business;
  reputation?: Reputation;
}
export interface StoredFile {
  id: string;
  name: string;
  size: number;
  contentHash: Hex;
  cid: string | null;
  visibility: 'PUBLIC' | 'PRIVATE';
  createdAt: string;
  owner?: { address: Hex };
}
export type TradeStatus =
  | 'REQUESTED'
  | 'NEGOTIATING'
  | 'AWAITING_SIGNATURES'
  | 'SIGNED'
  | 'AWAITING_FUNDING'
  | 'ACTIVE'
  | 'DISPUTED'
  | 'COMPLETED'
  | 'REFUNDED'
  | 'SETTLED'
  | 'CANCELLED'
  | 'DECLINED';
export interface OfferTerms {
  quantity: string;
  totalAmount: string;
  incoterm: string;
  deliveryPlace: string;
  inspectionRequirements: string;
  disputeRules: string;
  challengePeriodHours: number;
  fundingDeadline: string;
  arbitrator: string | null;
  milestones: { kind: string; title: string; attestor: string; amount: string; deadline: string }[];
}
export interface Offer {
  id: string;
  version: number;
  status: 'OPEN' | 'ACCEPTED' | 'SUPERSEDED';
  terms: OfferTerms;
  message: string;
  createdAt: string;
  proposedBy: { address: Hex };
}
export interface TradeMilestone {
  index: number;
  kind: string;
  title: string;
  attestor: Hex;
  amount: string;
  deadline: string;
  status: 'PENDING' | 'PASSED' | 'FAILED';
  attestedAt: string | null;
  evidenceHash: Hex | null;
  attestTxHash: Hex | null;
  releasedAt: string | null;
}
export interface Dispute {
  agreementId: Hex;
  openedBy: Hex;
  status: 'OPEN' | 'DECIDED' | 'EXECUTED' | 'TIMED_OUT' | 'WITHDRAWN';
  round: number;
  arbitrator: Hex | null;
  supplierBps: number | null;
  openedAt: string;
  decidedAt: string | null;
  evidence: { id: string; submittedBy: Hex; evidenceHash: Hex; uri: string; submittedAt: string; txHash: Hex }[];
}
export type PartyRole = 'BUYER' | 'SUPPLIER' | 'ATTESTOR' | 'ARBITRATOR';
export interface Trade {
  id: string;
  reference: string;
  status: TradeStatus;
  quantity: string;
  unit: string;
  message: string;
  agreementId: Hex | null;
  signedTerms: { signatureDeadline: string; fundingDeadline: string; challengePeriod: number; feeBps: number } | null;
  createdAt: string;
  product: Omit<Product, 'business'>;
  buyer: Business;
  supplier: Business;
  offers: Offer[];
  parties: { address: Hex; role: PartyRole; signature: Hex | null; signedAt: string | null }[];
  milestones: TradeMilestone[];
  files: StoredFile[];
  shipment: {
    carrier: string;
    trackingRef: string;
    origin: string;
    destination: string;
    status: string;
    eta: string | null;
    events: {
      id: string;
      status: string;
      location: string;
      note: string;
      reportedBy: Hex;
      occurredAt: string;
      file: { id: string; name: string } | null;
    }[];
  } | null;
  escrow: {
    status: string;
    totalAmount: string;
    locked: string;
    paidToSupplier: string;
    refundedToBuyer: string;
    fees: string;
    offerBy: Hex | null;
    offerAmount: string | null;
    dispute: Dispute | null;
  } | null;
  myRoles: PartyRole[];
  pendingEvents: { name: string; txHash: Hex }[];
}
export interface TradeListItem {
  id: string;
  reference: string;
  status: TradeStatus;
  quantity: string;
  unit: string;
  updatedAt: string;
  product: { name: string; category: string };
  buyer: { id: string; name: string };
  supplier: { id: string; name: string };
  escrow: { status: string; totalAmount: string; locked: string; paidToSupplier: string } | null;
  parties: { role: PartyRole }[];
}
export interface Batch {
  batchId: Hex;
  batchRef: string;
  supplier: Hex;
  agreementId: Hex | null;
  productCode: string;
  originCode: string;
  metadataHash: Hex;
  metadataUri: string;
  custodian: Hex;
  offeredTo: Hex | null;
  status: 'ACTIVE' | 'RECALLED';
  txHash: Hex;
  createdAt: string;
}
export interface BatchDetail extends Batch {
  documents: { docHash: Hex; docType: string; uri: string; addedBy: Hex; txHash: Hex; addedAt: string }[];
  custody: { id: string; from: Hex; to: Hex; occurredAt: string; txHash: Hex }[];
  inspections: { id: string; attestor: Hex; passed: boolean; evidenceHash: Hex; uri: string | null; attestedAt: string; txHash: Hex }[];
  names: Record<string, { id: string; name: string; status: VerificationStatus }>;
  matchesChain: boolean | null;
}
export interface Directory {
  verifiers: { address: Hex; name: string | null }[];
  arbitrators: { address: Hex; name: string | null }[];
}
