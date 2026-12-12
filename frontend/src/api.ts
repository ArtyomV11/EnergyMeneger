import { Injectable, inject, signal } from "@angular/core";
import {
  HttpClient,
  HttpErrorResponse,
  HttpInterceptorFn,
} from "@angular/common/http";
import { Router } from "@angular/router";
import { firstValueFrom, tap } from "rxjs";

export interface Workshop {
  id: number;
  name: string;
  simulationType: string;
  currentPowerKw: number;
  powerLimitKw: number;
  minPowerKw: number | null;
  maxPowerKw: number | null;
}
export interface Equipment {
  id: number;
  name: string;
  workshopId: number;
  workshopName: string;
  minPowerKw: number;
  maxPowerKw: number;
  currentPowerKw: number;
  priority: string;
  allowAutoShutdown: boolean;
  isEnabled: boolean;
}
export interface User {
  id: number;
  login: string;
  role: string;
  status: string;
  workshopId: number | null;
  workshopName: string | null;
}
interface Session {
  accessToken: string;
  expiresAt: string;
  user: User;
}
export interface Station {
  id: number;
  name: string;
  powerLimitKw: number;
}
export interface Summary {
  factoryId: number;
  factoryName: string;
  currentPowerKw: number;
  powerLimitKw: number;
  excessKw: number;
  lastObservedAt: string | null;
  workshops: Workshop[];
}
export interface EventRow {
  id: number;
  createdAt: string;
  actionType: string;
  reason: string;
  equipmentName: string | null;
  workshopName: string | null;
  userLogin: string | null;
  targetUserLogin: string | null;
}
export interface Point {
  id: number;
  recordedAt: string;
  endedAt: string | null;
  powerKw: number;
  objectName: string;
}
export interface Stats {
  energyKwh: number;
  minimumPowerKw: number | null;
  maximumPowerKw: number | null;
  averagePowerKw: number | null;
  coveredSeconds: number;
  missingSeconds: number;
}

const key = "energy.session";
function restore(): Session | null {
  try {
    const s = JSON.parse(
      sessionStorage.getItem(key) || "null",
    ) as Session | null;
    if (s?.accessToken && s.user && Date.parse(s.expiresAt) > Date.now())
      return s;
  } catch {
    /* Повреждённая запись требует нового входа. */
  }
  return null;
}
@Injectable({ providedIn: "root" })
export class Api {
  private http = inject(HttpClient);
  private router = inject(Router);
  session = signal(restore());
  get owner() {
    return this.session()?.user.role === "Owner";
  }
  get control() {
    return this.owner || this.session()?.user.role === "Foreman";
  }
  async login(login: string, password: string) {
    const session = await this.send<Session>("POST", "auth/login", {
      login,
      password,
    });
    sessionStorage.setItem(key, JSON.stringify(session));
    this.session.set(session);
  }
  logout() {
    this.session.set(null);
    sessionStorage.removeItem(key);
    void this.router.navigateByUrl("/login");
  }
  get<T>(path: string, params: Record<string, string | number> = {}) {
    return firstValueFrom(this.http.get<T>("/api/" + path, { params }));
  }
  send<T>(method: string, path: string, body?: unknown) {
    return firstValueFrom(
      this.http.request<T>(method, "/api/" + path, { body }),
    );
  }
}
export const authorize: HttpInterceptorFn = (req, next) => {
  const api = inject(Api);
  const token = api.session()?.accessToken;
  if (!token || !req.url.startsWith("/api/") || req.url === "/api/auth/login")
    return next(req);
  return next(
    req.clone({ setHeaders: { Authorization: "Bearer " + token } }),
  ).pipe(
    tap({
      error: (e) => {
        if (e.status === 401 && api.session()?.accessToken === token)
          api.logout();
      },
    }),
  );
};
export function message(e: unknown): string {
  if (e instanceof HttpErrorResponse)
    return (
      e.error?.message ||
      (e.status
        ? "Ошибка запроса (" + e.status + ")."
        : "Нет связи с API. Проверьте запуск сервера.")
    );
  return "Не удалось выполнить операцию.";
}
export const labels: Record<string, string> = {
  Owner: "Владелец",
  Foreman: "Начальник цеха",
  Worker: "Рабочий",
  Active: "Активен",
  Blocked: "Заблокирован",
  Dismissed: "Уволен",
  Critical: "P1 · Критический",
  Important: "P2 · Важный",
  Secondary: "P3 · Второстепенный",
  Virtual: "Виртуальный",
  EquipmentBased: "Со станками",
};
