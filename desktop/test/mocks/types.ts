export type ParsedFields = {
  customerName: string;
  customerEmail: string;
  customerStreet: string;
  customerZip: string;
  customerCity: string;
  productName: string;
  productNumber: string;
  quantity: number;
  deliveryName: string;
  deliveryStreet: string;
  deliveryZip: string;
  deliveryCity: string;
};

export type TargetSystem =
  | 'shopware'
  | 'shopify'
  | 'tiktok_shop'
  | 'hubspot'
  | 'email'
  | 'google_sheets'
  | 'csv';

export type TranscriptStatus = 'draft' | 'sent';

export type Transcript = {
  id: string;
  createdAt: string;
  transcriptText: string;
  fields: ParsedFields;
  status: TranscriptStatus;
  sentTarget?: TargetSystem;
  sentAt?: string;
  resultInfo?: string;
};

export type CatalogShop = 'shopware' | 'shopify' | 'tiktok_shop';

export type CatalogProduct = {
  shop: CatalogShop;
  externalId: string;
  number: string;
  name: string;
  priceGross: number;
  taxRate: number | null;
};

export type CredKey = string;
export type PreviewData = any;

export const TARGET_LABELS: Record<TargetSystem, string> = {
  shopware: 'Shopware',
  shopify: 'Shopify',
  tiktok_shop: 'TikTok Shop',
  hubspot: 'HubSpot',
  email: 'E-Mail',
  google_sheets: 'Google Sheets',
  csv: 'CSV',
};
