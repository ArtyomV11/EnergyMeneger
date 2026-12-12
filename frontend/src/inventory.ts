import { Component, Input, OnInit, DestroyRef, inject } from "@angular/core";
import { DecimalPipe, NgTemplateOutlet } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { Equipment, Workshop, labels } from "./api";
import { Page } from "./page";

type SortField =
  | "name"
  | "workshopName"
  | "currentPowerKw"
  | "priority"
  | "isEnabled";
type Draft = Pick<
  Equipment,
  | "name"
  | "workshopId"
  | "minPowerKw"
  | "maxPowerKw"
  | "priority"
  | "allowAutoShutdown"
>;

@Component({
  selector: "plant-inventory",
  imports: [FormsModule, DecimalPipe, NgTemplateOutlet],
  templateUrl: "./inventory.html",
})
export class Inventory extends Page implements OnInit {
  @Input() workshopId?: number;
  private destroy = inject(DestroyRef);
  private loadEquipment() {
    return this.api.get<Equipment[]>("equipment", this.workshopId ? {workshopId:this.workshopId} : {});
  }
  equipment: Equipment[] = [];
  workshops: Workshop[] = [];
  search = "";
  workshop = 0;
  state = "";
  cards = false;
  field: SortField = "name";
  direction = 1;
  draft: Draft | null = null;
  editId = 0;
  detail: Equipment | null = null;
  labels = labels;
  columns: { key: SortField; title: string }[] = [
    { key: "name", title: "Название" },
    { key: "workshopName", title: "Цех" },
    { key: "currentPowerKw", title: "Мощность, кВт" },
    { key: "priority", title: "Приоритет" },
    { key: "isEnabled", title: "Состояние" },
  ];
  ngOnInit() {
    this.cards = !!this.workshopId;
    void this.refresh();
    const timer = window.setInterval(() => {
      if (!this.busy && !this.draft && !this.detail) void this.refresh();
    }, 30000);
    this.destroy.onDestroy(() => window.clearInterval(timer));
  }
  refresh() {
    return this.run(async () => {
      [this.equipment, this.workshops] = await Promise.all([
        this.loadEquipment(),
        this.api.get<Workshop[]>("workshops"),
      ]);
      this.detail = null;
    });
  }
  get availableWorkshops() {
    return this.workshops.filter((w) => w.simulationType === "EquipmentBased" && (!this.workshopId || w.id === this.workshopId));
  }
  get filtered() {
    const query = this.search.trim().toLocaleLowerCase("ru");
    return this.equipment
      .filter(
        (e) =>
          (!this.workshop || e.workshopId === this.workshop) &&
          (!this.state || (this.state === "on") === e.isEnabled) &&
          (e.name + " " + e.workshopName)
            .toLocaleLowerCase("ru")
            .includes(query),
      )
      .sort((a, b) => {
        const x = a[this.field],
          y = b[this.field];
        if (this.field === "priority")
          return (
            this.direction * labels[String(x)].localeCompare(labels[String(y)])
          );
        return (
          this.direction *
          (typeof x === "string"
            ? x.localeCompare(String(y), "ru")
            : Number(x) - Number(y))
        );
      });
  }
  get total() {
    return this.equipment.reduce((sum, e) => sum + e.currentPowerKw, 0);
  }
  get enabled() {
    return this.equipment.filter((e) => e.isEnabled).length;
  }
  sort(field: SortField) {
    this.direction = field === this.field ? -this.direction : 1;
    this.field = field;
  }
  create() {
    this.editId = 0;
    this.detail = null;
    this.error = "";
    this.draft = {
      name: "",
      workshopId: this.availableWorkshops[0]?.id || 0,
      minPowerKw: 0,
      maxPowerKw: 1,
      priority: "Secondary",
      allowAutoShutdown: true,
    };
  }
  open(id: number, edit: boolean) {
    return this.run(async () => {
      const e = await this.api.get<Equipment>("equipment/" + id);
      this.draft = null;
      this.detail = edit ? null : e;
      if (edit) {
        this.editId = id;
        const {
          name,
          workshopId,
          minPowerKw,
          maxPowerKw,
          priority,
          allowAutoShutdown,
        } = e;
        this.draft = {
          name,
          workshopId,
          minPowerKw,
          maxPowerKw,
          priority,
          allowAutoShutdown,
        };
      }
    });
  }
  save() {
    const d = this.draft;
    if (!d || !d.name.trim() || d.minPowerKw > d.maxPowerKw) return;
    return this.run(async () => {
      await this.api.send(
        this.editId ? "PUT" : "POST",
        this.editId ? "equipment/" + this.editId : "equipment",
        d,
      );
      this.draft = null;
      this.notice = "Оборудование сохранено.";
      this.equipment = await this.loadEquipment();
    });
  }
  toggle(e: Equipment) {
    return this.run(async () => {
      const result = await this.api.send<{
        message: string;
        automaticallyDisabledIds: number[];
      }>(
        "POST",
        "equipment/" + e.id + "/" + (e.isEnabled ? "disable" : "enable"),
      );
      this.notice = result.message;
      if (result.automaticallyDisabledIds.length)
        this.notice +=
          " Автоматически отключены: " +
          result.automaticallyDisabledIds
            .map(
              (id) => this.equipment.find((x) => x.id === id)?.name || "#" + id,
            )
            .join(", ") +
          ".";
      this.detail = null;
      this.equipment = await this.loadEquipment();
    });
  }
  remove(e: Equipment) {
    if (!confirm("Удалить «" + e.name + "»?")) return;
    return this.run(async () => {
      await this.api.send("DELETE", "equipment/" + e.id);
      this.detail = null;
      this.notice = "Оборудование удалено.";
      this.equipment = await this.loadEquipment();
    });
  }
}
