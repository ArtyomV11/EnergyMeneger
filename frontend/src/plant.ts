import { Component, DestroyRef, inject, OnInit } from "@angular/core";
import { DecimalPipe } from "@angular/common";
import { ActivatedRoute, RouterLink } from "@angular/router";
import { Workshop, message } from "./api";
import { Inventory } from "./inventory";
import { Page } from "./page";

@Component({
  selector: "plant-overview",
  imports: [DecimalPipe, RouterLink, Inventory],
  templateUrl: "./plant.html",
})
export class Plant extends Page implements OnInit {
  private route = inject(ActivatedRoute);
  private destroy = inject(DestroyRef);
  workshops: Workshop[] = [];
  selected: Workshop | null = null;
  loaded = false;
  get detail() { return this.route.snapshot.paramMap.has("id"); }
  get total() { return this.workshops.reduce((sum,w) => sum + w.currentPowerKw, 0); }
  get limit() { return this.workshops.reduce((sum,w) => sum + w.powerLimitKw, 0); }
  ngOnInit() {
    let revision = 0;
    const refresh = async () => {
      const current = ++revision;
      const id = this.route.snapshot.paramMap.get("id");
      try {
        const data = id ? [await this.api.get<Workshop>("workshops/" + encodeURIComponent(id))]
                        : await this.api.get<Workshop[]>("workshops");
        if (current !== revision) return;
        this.workshops = data;
        this.selected = id ? data[0] : null;
        this.loaded = true;
        this.error = "";
      } catch (e) {
        if (current === revision) this.error = message(e);
      }
    };
    const subscription = this.route.paramMap.subscribe(() => {
      this.workshops = []; this.selected = null; this.loaded = false;
      void refresh();
    });
    const timer = window.setInterval(refresh, 30000);
    this.destroy.onDestroy(() => {
      revision++; subscription.unsubscribe(); window.clearInterval(timer);
    });
  }
}
