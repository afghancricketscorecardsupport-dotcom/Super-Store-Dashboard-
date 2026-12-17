export type ApiError = { error?: string; message?: string };

export class ApiRequestError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
    this.name = "ApiRequestError";
  }
}

const API_BASE = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL?.replace(/\/$/, "") ?? "";

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });
  const payload = await response.json().catch(() => ({})) as ApiError & T;
  if (!response.ok) {
    throw new ApiRequestError(
      response.status,
      payload.error ?? "request_failed",
      payload.message ?? `Request failed (${response.status})`,
    );
  }
  return payload;
}

export type Owner = { email: string };
export type ProfitabilityTotals = {
  sales_revenue: string;
  sales_returns: string;
  net_revenue: string;
  cost_of_goods_sold: string;
  gross_profit: string;
  operating_expenses: string;
  net_profit: string;
  net_tax: string;
};
export type ProfitabilityPoint = ProfitabilityTotals & { period: string };
export type ProfitabilityReport = {
  from: string | null;
  to: string | null;
  group_by: "day" | "month";
  basis: "posted_accounting_journals";
  note: string;
  totals: ProfitabilityTotals;
  series: ProfitabilityPoint[];
};

export type InventoryValuationItem = {
  id: string; sku: string | null; barcode: string | null; name: string; unit: string;
  category_id: string | null; is_active: boolean; stock_quantity: string; unit_cost: string;
  inventory_value: string; negative_stock: boolean;
};
export type InventoryValuation = {
  as_of: string | null;
  costing_method: "historical_weighted_purchase_average";
  items: InventoryValuationItem[];
  totals: { product_count: number; total_units: string; total_value: string; negative_stock_products: number };
};

export const api = {
  login: (email: string, password: string) =>
    request<{ owner: Owner }>("/api/v1/auth/login", {
      method: "POST", body: JSON.stringify({ email, password }),
    }),
  currentOwner: () => request<{ owner: Owner }>("/api/v1/auth/me"),
  logout: () => request<{ success: boolean }>("/api/v1/auth/logout", { method: "POST" }),
  inventoryValuation: (filters: { asOf?: string }) => {
    const params = new URLSearchParams();
    if (filters.asOf) params.set("as_of", filters.asOf);
    return request<InventoryValuation>(`/api/v1/reports/inventory-valuation?${params.toString()}`);
  },
  profitability: (filters: { from?: string; to?: string; groupBy?: "day" | "month" }) => {
    const params = new URLSearchParams();
    if (filters.from) params.set("from", filters.from);
    if (filters.to) params.set("to", filters.to);
    if (filters.groupBy) params.set("group_by", filters.groupBy);
    return request<ProfitabilityReport>(`/api/v1/reports/profitability?${params.toString()}`);
  },
};
