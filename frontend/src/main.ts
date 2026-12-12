import { Component, inject } from "@angular/core";
import { bootstrapApplication } from "@angular/platform-browser";
import { provideHttpClient, withInterceptors } from "@angular/common/http";
import {
  CanActivateFn,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
  provideRouter,
} from "@angular/router";
import { FormsModule } from "@angular/forms";
import { Api, authorize, labels, message } from "./api";
import { Plant } from "./plant";
import { Inventory } from "./inventory";
import { Administration } from "./administration";
import { Reports, Journal } from "./reports";

@Component({
  selector: "plant-login",
  imports: [FormsModule],
  template: ` <section class="login">
    <div class="eyebrow">ЛИЧНЫЙ КАБИНЕТ</div>
    <h1>Вход в систему</h1>
    <form #f="ngForm" (ngSubmit)="enter()">
      <label
        >Логин<input
          name="login"
          [(ngModel)]="login"
          required
          maxlength="100"
          autocomplete="username"
      /></label>
      <label
        >Пароль<input
          name="password"
          [(ngModel)]="password"
          required
          maxlength="128"
          type="password"
          autocomplete="current-password"
      /></label>
      @if (error) {
        <p class="error" role="alert">{{ error }}</p>
      }
      <button class="primary" [disabled]="f.invalid || !login.trim() || busy">
        {{ busy ? "Вход…" : "Войти" }}
      </button>
    </form>
  </section>`,
})
class Login {
  api = inject(Api);
  router = inject(Router);
  login = "";
  password = "";
  busy = false;
  error = "";
  async enter() {
    if (this.busy || !this.login.trim() || !this.password) return;
    this.busy = true;
    this.error = "";
    try {
      await this.api.login(this.login.trim(), this.password);
      await this.router.navigateByUrl("/plant");
    } catch (e) {
      this.error = message(e);
    } finally {
      this.busy = false;
    }
  }
}
const guard: CanActivateFn = (route) => {
  const api = inject(Api),
    router = inject(Router),
    s = api.session();
  if (!s || Date.parse(s.expiresAt) <= Date.now()) {
    if (s) api.logout();
    return router.parseUrl("/login");
  }
  return !route.data["owner"] || api.owner || router.parseUrl("/plant");
};
@Component({
  selector: "plant-app",
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: ` <header>
      <a class="brand" routerLink="/plant"
        ><svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true">
          <rect width="40" height="40" rx="10" fill="#ff8939" />
          <path d="M22 5 9 23h10l-2 12 15-21H21z" fill="#242427" /></svg
        >Энергоконтроль</a
      >
      @if (api.session(); as s) {
        <div class="account">
          <span>{{ s.user.login }} · {{ labels[s.user.role] }}</span
          ><button (click)="api.logout()">Выйти</button>
        </div>
      }
    </header>
    @if (api.session()) {
      <nav aria-label="Основное меню">
        @for (link of links; track link.path) {
          @if (!link.owner || api.owner) {
            <a [routerLink]="link.path" routerLinkActive="active">{{
              link.title
            }}</a>
          }
        }
      </nav>
    }
    <main><router-outlet /></main>
    <footer>
      Энергоконтроль <span>Мониторинг энергопотребления предприятия</span>
    </footer>`,
})
class App {
  api = inject(Api);
  labels = labels;
  links = [
    { path: "/plant", title: "Обзор завода", owner: false },
    { path: "/equipment", title: "Оборудование", owner: false },
    { path: "/workshops", title: "Цеха", owner: false },
    { path: "/substation", title: "Подстанция", owner: true },
    { path: "/users", title: "Сотрудники", owner: true },
    { path: "/reports", title: "Отчёты", owner: true },
    { path: "/logs", title: "Журнал", owner: true },
  ];
}
bootstrapApplication(App, {
  providers: [
    provideHttpClient(withInterceptors([authorize])),
    provideRouter([
      { path: "login", component: Login },
      { path: "plant", component: Plant, canActivate: [guard] },
      { path: "plant/:id", component: Plant, canActivate: [guard] },
      { path: "equipment", component: Inventory, canActivate: [guard] },
      ...["workshops", "substation", "users"].map((path) => ({
        path,
        component: Administration,
        canActivate: [guard],
        data: { section: path, owner: path !== "workshops" },
      })),
      {
        path: "reports",
        component: Reports,
        canActivate: [guard],
        data: { owner: true },
      },
      {
        path: "logs",
        component: Journal,
        canActivate: [guard],
        data: { owner: true },
      },
      { path: "**", redirectTo: "plant" },
    ]),
  ],
}).catch(console.error);
