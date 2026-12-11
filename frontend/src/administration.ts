import { Component, OnInit, inject } from "@angular/core";
import { ActivatedRoute } from "@angular/router";
import { FormsModule } from "@angular/forms";
import { DecimalPipe } from "@angular/common";
import { Page } from "./page";
import { Station, User, Workshop, labels } from "./api";

@Component({
  selector: "plant-administration",
  imports: [FormsModule, DecimalPipe],
  templateUrl: "./administration.html",
})
export class Administration extends Page implements OnInit {
  section: string = inject(ActivatedRoute).snapshot.data["section"];
  titles: Record<string, string> = {
    users: "Сотрудники",
    workshops: "Цехи",
    substation: "Подстанция",
  };
  workshops: Workshop[] = [];
  users: User[] = [];
  station: Station | null = null;
  selected: Workshop | null = null;
  employee: User | null = null;
  password = "";
  labels = labels;
  ngOnInit() {
    void this.load();
  }
  load() {
    return this.run(async () => {
      if (this.section === "substation")
        this.station = await this.api.get<Station>("substation");
      else {
        this.workshops = await this.api.get<Workshop[]>("workshops");
        if (this.section === "users")
          this.users = await this.api.get<User[]>("users");
      }
    });
  }
  openWorkshop(id: number) {
    return this.run(async () => {
      this.selected = await this.api.get<Workshop>("workshops/" + id);
    });
  }
  saveWorkshop(w: Workshop) {
    return this.run(async () => {
      const { name, simulationType, powerLimitKw, minPowerKw, maxPowerKw } = w;
      await this.api.send("PUT", "workshops/" + w.id, {
        name,
        simulationType,
        powerLimitKw,
        minPowerKw,
        maxPowerKw,
      });
      this.selected = null;
      this.notice = "Настройки цеха сохранены.";
      this.workshops = await this.api.get<Workshop[]>("workshops");
    });
  }
  saveStation(s: Station) {
    return this.run(async () => {
      this.station = await this.api.send<Station>("PUT", "substation", {
        name: s.name,
        powerLimitKw: s.powerLimitKw,
      });
      this.notice = "Настройки подстанции сохранены.";
    });
  }
  openUser(u?: User) {
    this.error = "";
    this.notice = "";
    this.password = "";
    this.employee = u
      ? { ...u }
      : {
          id: 0,
          login: "",
          role: "Worker",
          status: "Active",
          workshopId: this.workshops[0]?.id ?? null,
          workshopName: null,
        };
  }
  saveUser(u: User) {
    if (
      u.id &&
      u.status === "Dismissed" &&
      !confirm(
        "Уволить сотрудника? Сервер запрещает последующее редактирование этой записи.",
      )
    )
      return;
    return this.run(async () => {
      const { role, status, login, workshopId } = u;
      if (u.id)
        await this.api.send("PUT", "users/" + u.id, {
          role,
          status,
          workshopId,
        });
      else
        await this.api.send("POST", "users", {
          login,
          role,
          workshopId,
          password: this.password,
        });
      this.password = "";
      this.employee = null;
      this.notice = "Сотрудник сохранён.";
      this.users = await this.api.get<User[]>("users");
    });
  }
}
