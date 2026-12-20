import type { AuditLogEntry, KpiSnapshot, Prescription, TransitionPayload, WorkflowStage } from '../types/pharmacy';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api/v1';

class ApiClient {
  private token: string | null = null;

  setToken(token: string | null): void {
    this.token = token;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    if (!headers.has('Content-Type') && init.body) headers.set('Content-Type', 'application/json');
    if (this.token) headers.set('Authorization', `Bearer ${this.token}`);

    const response = await fetch(`${API_BASE}${path}`, { ...init, headers });
    if (!response.ok) {
      let detail = `Request failed (${response.status})`;
      try {
        const body = await response.json();
        if (body?.detail) detail = String(body.detail);
      } catch {
        // ignore JSON parse errors
      }
      throw new Error(detail);
    }
    return (await response.json()) as T;
  }

  listPrescriptions(stage?: WorkflowStage): Promise<Prescription[]> {
    const qs = stage ? `?stage=${encodeURIComponent(stage)}` : '';
    return this.request<Prescription[]>(`/prescriptions${qs}`);
  }

  transitionPrescription(id: string, payload: TransitionPayload): Promise<Prescription> {
    return this.request<Prescription>(`/prescriptions/${encodeURIComponent(id)}/transition`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  getKpi(): Promise<KpiSnapshot> {
    return this.request<KpiSnapshot>('/kpi');
  }

  getAuditLogs(limit = 100): Promise<AuditLogEntry[]> {
    return this.request<AuditLogEntry[]>(`/audit-logs?limit=${limit}`);
  }
}

export const apiClient = new ApiClient();