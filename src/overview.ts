import { App, Modal } from "obsidian";
import { Page } from "./model";

export interface OverviewOpts {
  title: string;
  pages: Page[];
  current: number;
  tags: string[];
  props: Record<string, string>;
  drawThumb: (page: Page, canvas: HTMLCanvasElement) => void;
  onJump: (i: number) => void;
  onRename: (i: number, title: string) => void;
  onTagClick: (tag: string) => void;
  onReorder: (from: number, to: number) => void;
  onAddPage: (afterIndex: number) => void;
  onDeletePage: (i: number) => boolean;
}

export class OverviewModal extends Modal {
  constructor(app: App, private opts: OverviewOpts) {
    super(app);
  }

  onOpen() {
    this.modalEl.addClass("ip-overview-modal");
    this.render();
  }

  private render() {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("ip-overview");

    const head = contentEl.createDiv({ cls: "ip-ov-head" });
    head.createEl("h3", { text: this.opts.title || "Contents" });
    const addEnd = head.createEl("button", {
      cls: "ip-ov-addbtn mod-cta",
      text: "＋ Add page",
    });
    addEnd.onclick = () => {
      this.opts.onAddPage(this.opts.pages.length - 1);
      this.render();
    };

    if (this.opts.tags.length || Object.keys(this.opts.props).length) {
      const meta = contentEl.createDiv({ cls: "ip-ov-meta" });
      for (const t of this.opts.tags) {
        const chip = meta.createEl("button", {
          cls: "ip-chip ip-tagchip",
          text: "#" + t,
        });
        chip.onclick = () => this.opts.onTagClick(t);
      }
      for (const k of Object.keys(this.opts.props)) {
        meta.createEl("span", {
          cls: "ip-chip ip-propchip",
          text: `${k}: ${this.opts.props[k]}`,
        });
      }
    }

    // Table of contents (titled pages as jump links)
    const toc = contentEl.createDiv({ cls: "ip-ov-toc" });
    toc.createEl("div", { cls: "ip-ov-section", text: "Jump to page" });
    this.opts.pages.forEach((p, i) => {
      const row = toc.createDiv({ cls: "ip-ov-tocrow" });
      const link = row.createEl("a", {
        cls: "ip-ov-link",
        text: `${i + 1}. ${p.title || this.pageLabel(p)}`,
      });
      link.onclick = () => {
        this.opts.onJump(i);
        this.close();
      };
    });

    // Thumbnail grid
    const grid = contentEl.createDiv({ cls: "ip-ov-grid" });
    this.opts.pages.forEach((p, i) => {
      const cell = grid.createDiv({ cls: "ip-ov-cell" });
      if (i === this.opts.current) cell.addClass("ip-ov-current");

      const cw = cell.createDiv({ cls: "ip-ov-thumbwrap" });
      const canvas = cw.createEl("canvas", { cls: "ip-ov-thumb" });
      try {
        this.opts.drawThumb(p, canvas);
      } catch (_) {}
      canvas.onclick = () => {
        this.opts.onJump(i);
        this.close();
      };

      const bar = cell.createDiv({ cls: "ip-ov-cellbar" });
      bar.createSpan({ cls: "ip-ov-num", text: String(i + 1) });
      const up = bar.createEl("button", { text: "↑" });
      up.onclick = () => {
        if (i > 0) {
          this.opts.onReorder(i, i - 1);
          this.render();
        }
      };
      const down = bar.createEl("button", { text: "↓" });
      down.onclick = () => {
        if (i < this.opts.pages.length - 1) {
          this.opts.onReorder(i, i + 1);
          this.render();
        }
      };
      const add = bar.createEl("button", { cls: "ip-ov-add", text: "＋" });
      add.setAttribute("aria-label", "Insert page after this one");
      add.onclick = () => {
        this.opts.onAddPage(i);
        this.render();
      };
      const del = bar.createEl("button", { cls: "ip-ov-del", text: "🗑" });
      del.setAttribute("aria-label", "Delete this page");
      let armed = false;
      let timer: number | undefined;
      del.onclick = () => {
        if (!armed) {
          // two-tap confirm so a page isn't deleted by accident
          armed = true;
          del.addClass("ip-ov-del-armed");
          del.setText("Delete?");
          timer = window.setTimeout(() => {
            armed = false;
            del.removeClass("ip-ov-del-armed");
            del.setText("🗑");
          }, 3000);
          return;
        }
        if (timer) window.clearTimeout(timer);
        if (this.opts.onDeletePage(i)) {
          if (this.opts.current > i) this.opts.current -= 1;
          else if (this.opts.current >= this.opts.pages.length)
            this.opts.current = this.opts.pages.length - 1;
          this.render();
        }
      };

      const titleInput = cell.createEl("input", {
        cls: "ip-ov-title",
        attr: { type: "text", placeholder: "Untitled page" },
      }) as HTMLInputElement;
      titleInput.value = p.title || "";
      titleInput.onchange = () =>
        this.opts.onRename(i, titleInput.value.trim());
    });
  }

  private pageLabel(p: Page): string {
    if (p.kind === "pdf") return `PDF page ${p.pdfPage ?? "?"}`;
    return (p.template || "blank") + " page";
  }

  onClose() {
    this.contentEl.empty();
  }
}
