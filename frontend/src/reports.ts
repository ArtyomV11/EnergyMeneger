import { Component, OnInit } from "@angular/core";
import { DatePipe, DecimalPipe } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { Equipment, EventRow, Point, Stats, Summary, Workshop } from "./api";
import { Page } from "./page";

function localInput(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
@Component({
  selector: "plant-reports",
  imports: [DatePipe, DecimalPipe, FormsModule],
  templateUrl: "./reports.html",
})
export class Reports extends Page implements OnInit {
  summary: Summary | null = null;
  equipment: Equipment[] = [];
  scope = "factory";
  objectId = 0;
  from = localInput(new Date(Date.now() - 86400000));
  to = localInput(new Date());
  stats: Stats | null = null;
  history: Point[] = [];
  page = 1;
  size = 25;
  get objects(): Pick<Workshop, "id" | "name">[] {
    if (this.scope === "equipment") return this.equipment;
    if (this.scope === "workshop") return this.summary?.workshops || [];
    return this.summary
      ? [{ id: this.summary.factoryId, name: this.summary.factoryName }]
      : [];
  }
  get periodError() {
    const a = Date.parse(this.from),
      b = Date.parse(this.to);
    if (!Number.isFinite(a) || !Number.isFinite(b))
      return "Укажите начало и конец периода.";
    if (b <= a) return "Конец периода должен быть позже начала.";
    if (b - a > 31 * 86400000) return "Максимальный период — 31 день.";
    return "";
  }
  ngOnInit() {
    void this.load();
  }
  load() {
    return this.run(async () => {
      [this.summary, this.equipment] = await Promise.all([
        this.api.get<Summary>("reports/summary"),
        this.api.get<Equipment[]>("equipment"),
      ]);
      this.chooseScope();
    });
  }
  reset() {
    this.stats = null;
    this.history = [];
    this.page = 1;
  }
  chooseScope() {
    this.objectId = this.objects[0]?.id || 0;
    this.reset();
  }
  report(page: number) {
    if (this.periodError || !this.objectId) return;
    return this.run(async () => {
      const params = {
        scope: this.scope,
        id: this.objectId,
        from: new Date(this.from).toISOString(),
        to: new Date(this.to).toISOString(),
      };
      const [stats, history] = await Promise.all([
        this.api.get<Stats>("reports/statistics", params),
        this.scope === "factory"
          ? Promise.resolve([])
          : this.api.get<Point[]>("reports/history", {
              ...params,
              page,
              size: this.size,
            }),
      ]);
      this.stats = stats;
      this.history = history;
      this.page = page;
    });
  }
}
@Component({
  selector: "plant-journal",
  imports: [DatePipe],
  template: ` <div class="eyebrow">ПРОИЗВОДСТВО / СОБЫТИЯ</div>
    <div class="title">
      <h1>Журнал действий</h1>
      <button (click)="load(1)" [disabled]="busy">Обновить</button>
    </div>
    @if (error) {
      <p role="alert" class="error">{{ error }}</p>
    }
    <section class="scroll">
      <table>
        <thead>
          <tr>
            <th>Время</th>
            <th>Событие</th>
            <th>Инициатор</th>
            <th>Объект</th>
            <th>Причина</th>
          </tr>
        </thead>
        <tbody>
          @for (e of events; track e.id) {
            <tr>
              <td>{{ e.createdAt | date: "dd.MM.yyyy HH:mm:ss" }}</td>
              <td>{{ e.actionType }}</td>
              <td>{{ e.userLogin || "Система" }}</td>
              <td>
                {{
                  e.equipmentName || e.targetUserLogin || e.workshopName || "—"
                }}
              </td>
              <td>{{ e.reason }}</td>
            </tr>
          } @empty {
            <tr>
              <td colspan="5">{{ busy ? "Загрузка…" : "Записей нет." }}</td>
            </tr>
          }
        </tbody>
      </table>
      <div class="pager">
        <button [disabled]="busy || page === 1" (click)="load(page - 1)">
          Назад</button
        ><span>Страница {{ page }}</span
        ><button
          [disabled]="busy || events.length < size"
          (click)="load(page + 1)"
        >
          Далее
        </button>
      </div>
    </section>`,
})
export class Journal extends Page implements OnInit {
  events: EventRow[] = [];
  page = 1;
  size = 25;
  ngOnInit() {
    void this.load(1);
  }
  load(page: number) {
    return this.run(async () => {
      this.events = await this.api.get<EventRow[]>("logs", {
        page,
        size: this.size,
      });
      this.page = page;
    });
  }
}
