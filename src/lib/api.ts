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

export const api = {
  login: (email: string, password: string) =>
    request<{ owner: Owner }>("/api/v1/auth/login", {
      method: "POST", body: JSON.stringify({ email, password }),
    }),
  currentOwner: () => request<{ owner: Owner }>("/api/v1/auth/me"),
  logout: () => request<{ success: boolean }>("/api/v1/auth/logout", { method: "POST" }),
  profitability: (filters: { from?: string; to?: string; groupBy?: "day" | "month" }) => {
    const params = new URLSearchParams();
    if (filters.from) params.set("from", filters.from);
    if (filters.to) params.set("to", filters.to);
    if (filters.groupBy) params.set("group_by", filters.groupBy);
    return request<ProfitabilityReport>(`/api/v1/reports/profitability?${params.toString()}`);
  },
};
