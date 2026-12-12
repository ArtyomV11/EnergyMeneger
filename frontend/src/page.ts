import { inject } from "@angular/core";
import { Api, message } from "./api";

export abstract class Page {
  readonly api = inject(Api);
  busy = false;
  error = "";
  notice = "";

  async run(operation: () => Promise<void>) {
    if (this.busy) return;
    this.busy = true;
    this.error = "";
    this.notice = "";
    try {
      await operation();
    } catch (e) {
      this.error = message(e);
    } finally {
      this.busy = false;
    }
  }
}
