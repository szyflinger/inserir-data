const { Plugin, PluginSettingTab, Setting, EditorSuggest, Menu, Platform, moment, setIcon } = require("obsidian");

const DEFAULTS = {
  atEnabled: true,
  ampEnabled: true,
  format: "DD/MM/YYYY",
  suffix: "***",
  blankLine: false,
  lineAbove: false,
  language: "pt",
  logHeading: "# Log",
};

const LABELS = {
  en: { today: "Today", yesterday: "Yesterday", tomorrow: "Tomorrow", other: "Other date…" },
  pt: { today: "Hoje", yesterday: "Ontem", tomorrow: "Amanhã", other: "Outra data…" },
};
const LOCALE = { en: "en-US", pt: "pt-BR" };
const OPTIONS = [
  { key: "today", offset: 0 },
  { key: "yesterday", offset: -1 },
  { key: "tomorrow", offset: 1 },
  { key: "other" },
];

// Início da linha ou um caractere que não faça parte de palavra: evita e-mails, "P&D" e "&&".
const TRIGGER = /(?:^|[^`@&A-Za-z0-9À-ÿ_])([@&])([^@&]{0,40})$/;

const LOG = "log";
const HOLD_MENU = [
  { id: "lista", title: "Inserir data", icon: "calendar" },
  { id: "lista-linha", title: "Inserir data ***", icon: "calendar-plus" },
  { id: "log-escolher", title: "Log (escolher)", icon: "bookmark-minus" },
];

const plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** "25/12", "25-12-26" ou "25/12/2026" (dia/mês/ano). */
function parseTyped(query) {
  const m = query.match(/^(\d{1,2})[\/.\-](\d{1,2})(?:[\/.\-](\d{4}|\d{2}))?$/);
  if (!m) return null;
  const year = !m[3] ? moment().year() : m[3].length === 2 ? 2000 + +m[3] : +m[3];
  const date = moment([year, +m[2] - 1, +m[1]]);
  return date.isValid() ? date : null;
}

/** Títulos da nota, fora das propriedades e de blocos de código: [{ line, level, text }]. */
function findHeadings(lines) {
  const headings = [];
  let i = 0;
  if (lines[0]?.trimEnd() === "---") {
    const end = lines.findIndex((l, n) => n > 0 && l.trimEnd() === "---");
    if (end > 0) i = end + 1;
  }
  let fence = null;
  let paragraph = -1;
  for (; i < lines.length; i++) {
    const line = lines[i];
    const mark = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (mark && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim()) fence = null;
      continue;
    }
    if (mark && !(mark[1][0] === "`" && mark[2].includes("`"))) {
      fence = mark[1];
      paragraph = -1;
      continue;
    }
    const atx = line.match(/^ {0,3}(#{1,6})(?:\s+(.*?))?\s*$/);
    const underline = paragraph >= 0 && line.match(/^ {0,3}(=+|-+)\s*$/);
    if (atx) headings.push({ line: i, level: atx[1].length, text: atx[2] ?? "" });
    else if (underline) headings.push({ line: paragraph, level: underline[1][0] === "=" ? 1 : 2, text: "" });
    if (atx || underline || !line.trim() || /^\s*(>|[-*+]\s|\d+[.)]\s|\||([-*_])(\s*\2){2,}\s*$)/.test(line)) paragraph = -1;
    else if (paragraph < 0) paragraph = i;
  }
  return headings;
}

/**
 * Onde entra um registro novo no fim da seção, como na Capture do QuickAdd.
 * Devolve { line, cut, create }: inserir depois da linha "line"; "cut" descarta a linha vazia final da nota.
 */
function findLogSpot(lines, heading) {
  const title = heading.replace(/^\s*#+\s*/, "").trim();
  const headings = findHeadings(lines);
  const isLetter = /[\p{L}\p{N}]/u;
  const found =
    headings.find((h) => h.text === title) ??
    headings.find((h) => h.text.startsWith(title) && !isLetter.test(h.text.charAt(title.length)));
  if (!found) return { create: true };

  const next = headings.find((h) => h.line > found.line && h.level <= found.level);
  const end = next ? next.line : lines.length;
  let line = end - 1;
  while (line > found.line && !lines[line].trim()) line--;
  // Seção vazia: mantém a linha em branco que já existe abaixo do título.
  if (line === found.line && line + 1 < end) line++;
  return { line, cut: line + 2 === lines.length && lines[line + 1] === "" };
}

module.exports = class InserirData extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULTS, await this.loadData());

    const suggest = (this.suggest = new DateSuggest(this));
    this.registerEditorSuggest(suggest);
    // O Obsidian usa a primeira sugestão que responder: passa à frente do Natural Language Dates.
    const list = this.app.workspace.editorSuggest?.suggests;
    if (Array.isArray(list) && list.includes(suggest)) {
      list.splice(list.indexOf(suggest), 1);
      list.unshift(suggest);
    }

    const calendar = (trigger) => (editor) => {
      const start = editor.getCursor("from");
      const end = editor.getCursor("to");
      this.pickDate(editor, end, (date) => this.insert(editor, date, trigger, start, end));
    };
    this.addCommand({
      id: "calendario",
      name: "Inserir data pelo calendário",
      icon: "calendar",
      editorCallback: calendar("@"),
    });
    this.addCommand({
      id: "calendario-linha",
      name: "Inserir data com *** pelo calendário",
      icon: "calendar-plus",
      editorCallback: calendar("&"),
    });

    // Antes de registrar o comando: é o registro que faz a barra do celular ser remontada.
    this.prepareToolbar();
    this.addCommand({
      id: LOG,
      name: "Log",
      icon: "bookmark-minus",
      editorCallback: (editor) => {
        this.insertLog(editor, moment());
        editor.focus();
      },
    });
    this.addCommand({
      id: "log-escolher",
      name: "Log (escolher)",
      icon: "bookmark-minus",
      editorCallback: (editor) =>
        this.pickDate(editor, editor.getCursor("to"), (date) => this.insertLog(editor, date)),
    });
    this.addCommand({
      id: "lista",
      name: "Inserir data (lista do @)",
      icon: "calendar",
      editorCallback: (editor) => this.suggest.openAt(editor, "@"),
    });
    this.addCommand({
      id: "lista-linha",
      name: "Inserir data com *** (lista do &)",
      icon: "calendar-plus",
      editorCallback: (editor) => this.suggest.openAt(editor, "&"),
    });

    this.addSettingTab(new Ajustes(this.app, this));
  }

  format(date, format) {
    return date.format(format || this.settings.format.trim() || DEFAULTS.format);
  }

  /**
   * Troca o trecho start–end pela data e, com "&", acrescenta a linha com ***.
   * Com "above", deixa uma linha vazia acima da data e o cursor nela, como no Log.
   */
  insert(editor, date, trigger, start, end, format, above = this.settings.lineAbove) {
    let text = this.format(date, format);
    const suffix = this.settings.suffix.trim();
    if (trigger === "&" && suffix && !editor.inTableCell) {
      const line = editor.getLine(start.line);
      // Dentro de citações e callouts as linhas novas continuam no bloco.
      const quote = line.slice(0, start.ch).match(/^\s*(?:>\s?)*/)[0];
      const br = "\n" + (quote.includes(">") ? quote : "");
      text += (this.settings.blankLine ? br : "") + br + suffix;
      // Texto que já estava depois do cursor desce, para não estragar o ***.
      if (editor.getLine(end.line).slice(end.ch).trim()) text += br;
    }
    if (trigger === "&" && above && !editor.inTableCell) {
      const before = editor.getLine(start.line).slice(0, start.ch);
      const quote = before.match(/^\s*(?:>\s?)*/)[0];
      const br = "\n" + (quote.includes(">") ? quote : "");
      // Linha vazia ou só com o marcador da lista: ela mesma vira a linha acima da data.
      const empty = /^(?:(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?)?$/.test(before.slice(quote.length));
      editor.replaceRange((empty ? br : br + br) + text, start, end);
      editor.setCursor(empty ? start : { line: start.line + 1, ch: br.length - 1 });
      return;
    }
    editor.replaceRange(text, start, end);
    const lines = text.split("\n");
    const last = lines[lines.length - 1].length;
    editor.setCursor({
      line: start.line + lines.length - 1,
      ch: lines.length > 1 ? last : start.ch + last,
    });
  }

  /** Acrescenta data e *** no fim da seção Log e deixa o cursor na linha acima da data. */
  insertLog(editor, date) {
    const heading = this.settings.logHeading.trim() || DEFAULTS.logHeading;
    const suffix = this.settings.suffix.trim();
    const entry = "\n" + this.format(date) + (suffix ? "\n" + suffix : "");
    const lines = editor.getValue().split("\n");
    const spot = findLogSpot(lines, heading);
    const last = lines.length - 1;
    const endOf = (line) => ({ line, ch: lines[line].length });
    let cursor;
    if (spot.create) {
      const title = /^\s*#/.test(heading) ? heading : `# ${heading}`;
      editor.replaceRange((lines[last] ? "\n" : "") + title + "\n\n" + entry, endOf(last));
      cursor = { line: last + (lines[last] ? 1 : 0) + 2, ch: 0 };
    } else {
      editor.replaceRange("\n" + entry, endOf(spot.line), endOf(spot.cut ? last : spot.line));
      cursor = { line: spot.line + 1, ch: 0 };
    }
    editor.setCursor(cursor);
    editor.scrollIntoView({ from: cursor, to: { line: Math.min(cursor.line + 2, editor.lastLine()), ch: 0 } }, true);
  }

  /** Botão da barra do celular: toque registra hoje no Log; segurar abre o menu. */
  prepareToolbar() {
    const commandId = `${this.manifest.id}:${LOG}`;
    this.toolbarButtons = new WeakMap();

    // Barra nativa: o botão precisa declarar que tem menu ao segurar, como o de link do próprio
    // Obsidian. É API interna; se mudar, o toque simples continua.
    // Usa createBarButton, e não commandButton, para não disputar com o plugin Selecionar linha.
    const commandName = () => this.app.commands.findCommand(commandId)?.name;
    const bar = this.app.mobileToolbar;
    const original = bar?.createBarButton;
    if (typeof original === "function") {
      const plugin = this;
      let active = true;
      const wrapped = function (title, ...rest) {
        const button = original.call(this, title, ...rest);
        try {
          if (active && button && title === commandName()) {
            plugin.toolbarButtons.set(button.el, button);
            button.setMenu({ on: "hold", show: (pos) => plugin.openHoldMenu(button, pos) });
          }
        } catch (e) {
          console.error("Inserir data: menu do botão indisponível", e);
        }
        return button;
      };
      bar.createBarButton = wrapped;
      this.register(() => {
        active = false;
        if (bar.createBarButton === wrapped) delete bar.createBarButton;
      });
    }

    // Barra em HTML: o toque longo chega como "contextmenu".
    let held = null;
    this.registerDomEvent(document, "contextmenu", (evt) => {
      const el = evt.target instanceof Element ? evt.target.closest(".mobile-toolbar-option") : null;
      if (!el || el.getAttribute("aria-label") !== commandName()) return;
      evt.preventDefault();
      held = el;
      this.openHoldMenu(this.toolbarButtons.get(el), { x: evt.clientX, y: evt.clientY });
    });
    // Soltar o dedo depois do toque longo não pode contar como toque simples.
    this.registerDomEvent(document, "pointerdown", () => (held = null), true);
    this.registerDomEvent(
      document,
      "click",
      (evt) => {
        if (!held?.contains(evt.target)) return;
        held = null;
        evt.preventDefault();
        evt.stopPropagation();
      },
      true
    );
  }

  openHoldMenu(button, pos) {
    const items = HOLD_MENU.map(({ id, title, icon }) => ({
      title,
      icon,
      onClick: () => this.app.commands.executeCommandById(`${this.manifest.id}:${id}`),
    }));
    const bar = this.app.mobileToolbar;
    if (button && typeof bar?.showToolbarMenu === "function") {
      bar.showToolbarMenu(button, items, pos);
      return;
    }
    const menu = new Menu();
    for (const { title, icon, onClick } of items) {
      menu.addItem((item) => item.setTitle(title).setIcon(icon).onClick(onClick));
    }
    menu.showAtPosition(pos);
  }

  /** Para outros plugins (QuickAdd, Templater): abre o seletor e devolve a data formatada, ou null sem escolha. */
  escolherData({ format } = {}) {
    const editor = this.app.workspace.activeEditor?.editor ?? null;
    return new Promise((resolve) => {
      this.pickDate(editor, editor?.getCursor(), (date) => resolve(this.format(date, format)), () => resolve(null));
    });
  }

  /** Abre junto ao cursor o campo de data das propriedades do Obsidian. */
  pickDate(editor, pos, onPick, onCancel) {
    this.closePicker?.();
    const doc = editor?.cm?.dom?.ownerDocument ?? activeDocument;
    const box = doc.body.createDiv("insdt-picker metadata-property-value");
    const win = doc.defaultView;
    // Cursor fora da tela (nota rolada): usa o centro da janela.
    let at = editor?.cm?.coordsAtPos?.(editor.posToOffset(pos));
    if (!at || at.top < 0 || at.bottom > win.innerHeight) at = { left: win.innerWidth / 2 - 90, bottom: win.innerHeight / 4 };
    box.style.left = `${Math.max(8, Math.min(at.left, win.innerWidth - 190))}px`;
    box.style.top = `${Math.max(8, Math.min(at.bottom + 4, win.innerHeight - 60))}px`;

    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      this.closePicker = null;
      doc.removeEventListener("keydown", onEscape, true);
      field?.popover?.close?.("dismiss");
      box.remove();
      const date = value ? moment(value, "YYYY-MM-DD") : null;
      // Insere antes de devolver o foco: no iPhone o teclado demora a voltar.
      if (date?.isValid()) onPick(date);
      else onCancel?.();
      editor?.focus();
    };
    const onEscape = (evt) => {
      if (evt.key !== "Escape") return;
      evt.preventDefault();
      evt.stopPropagation();
      finish("");
    };
    doc.addEventListener("keydown", onEscape, true);
    this.closePicker = () => finish("");

    let openedAt = 0;
    const field = this.nativeField(box, () => {
      const value = field.getValue();
      // Vindo do menu do botão, o iPhone pode devolver o foco ao editor logo após abrir: tenta de novo.
      if (!done && !value && Platform.isIosApp && Date.now() - openedAt < 500) {
        window.setTimeout(() => !done && field.focus(), 60);
        return;
      }
      finish(value);
    });
    if (field.openCalendar) {
      // Computador: calendário do Obsidian. Clicar em um dia já insere; digitando no campo, Enter.
      field.onChange((value) => {
        if (value && !box.contains(doc.activeElement)) finish(value);
      });
      // Esc ou "Limpar" no calendário cancela, em vez de voltar o foco para o campo.
      const onPopoverClose = field.handlePopoverClose;
      if (onPopoverClose)
        field.handlePopoverClose = (reason) => (reason === "dismiss" ? onPopoverClose.call(field, reason) : finish(""));
      field.focus();
      field.openCalendar({ focusCalendar: true });
    } else {
      // Celular: seletor do sistema. Tocar em um dia já insere; fechar o seletor também confirma.
      const { inputEl } = field;
      const today = moment().format("YYYY-MM-DD");
      openedAt = Date.now();
      let previous = "";
      inputEl.addEventListener("input", () => {
        const { value } = inputEl;
        const before = previous;
        previous = value;
        if (!value) return;
        if (Platform.isIosApp) {
          // O iOS marca hoje sozinho ao abrir: isso não é escolha.
          if (!before && value === today && Date.now() - openedAt < 800) return;
          // Mesmo dia em outro mês ou ano: ainda está girando a roda de mês e ano.
          if (value.slice(8) === (before || today).slice(8)) return;
        }
        finish(value);
      });
      if (Platform.isIosApp) box.addClass("is-hidden");
      field.focus();
      if (!Platform.isIosApp) {
        try {
          inputEl.showPicker();
        } catch (e) {
          // Sem suporte: o campo continua visível para tocar.
        }
      }
    }
  }

  nativeField(box, onDone) {
    const render = this.app.metadataTypeManager?.registeredTypeWidgets?.date?.render;
    try {
      const field = render(box, null, { app: this.app, key: "", sourcePath: "", onChange() {}, blur: onDone }).dateInput;
      if (field.openCalendar || field.inputEl) return field.onBlur(onDone);
    } catch (e) {
      // Componente interno indisponível nesta versão: usa o campo de data simples.
    }
    box.empty();
    const inputEl = box.createEl("input", { type: "date", cls: "metadata-input" });
    inputEl.addEventListener("blur", onDone);
    inputEl.addEventListener("keydown", (evt) => {
      if (evt.key === "Enter") onDone();
    });
    return { inputEl, getValue: () => inputEl.value, focus: () => inputEl.focus() };
  }

  onunload() {
    this.closePicker?.();
  }

  /** Expressões do Natural Language Dates ("next monday"), se ele estiver ativo. */
  naturalDates(query) {
    const nl = this.app.plugins?.plugins?.["nldates-obsidian"];
    if (!nl || !query || /^\s/.test(query)) return [];
    try {
      const source = this.app.workspace.editorSuggest?.suggests?.find(
        (s) => s.plugin === nl && typeof s.getDateSuggestions === "function"
      );
      const labels = source?.getDateSuggestions({ query }).map((s) => s.label) ?? [];
      return (labels.length ? labels : [query])
        .map((label) => ({
          label,
          date: (label.startsWith("time:") ? nl.parseTime(label.slice(5)) : nl.parseDate(label)).moment,
          format: label.startsWith("time:") ? nl.settings.timeFormat : undefined,
        }))
        .filter((s) => s.date?.isValid());
    } catch (e) {
      return [];
    }
  }

  suggestions(query) {
    const labels = LABELS[this.settings.language] ?? LABELS.pt;
    const q = plain(query);
    const matches = (names) => OPTIONS.filter(({ key }) => plain(names[key]).startsWith(q));
    // O idioma escolhido tem prioridade: em inglês, "@o" é "Other", não "Ontem".
    const found = [labels, LABELS.en, LABELS.pt].map(matches).find((l) => l.length) ?? [];
    const options = found.map(({ key, offset }) => ({
      label: labels[key],
      date: offset === undefined ? null : moment().startOf("day").add(offset, "days"),
    }));
    if (options.length) return options;

    const typed = parseTyped(query);
    if (typed) {
      const locale = LOCALE[this.settings.language] ?? LOCALE.pt;
      return [{ label: typed.toDate().toLocaleDateString(locale, { weekday: "long" }), date: typed }];
    }
    return this.naturalDates(query);
  }
};

class DateSuggest extends EditorSuggest {
  constructor(plugin) {
    super(plugin.app);
    this.dates = plugin;
    this.manual = null;
  }

  /** Abre a lista no cursor sem precisar digitar @ ou &; o que for digitado em seguida filtra. */
  openAt(editor, trigger) {
    const start = editor.getCursor("to");
    editor.setCursor(start);
    editor.focus();
    const manual = { trigger, start };
    let tries = 0;
    // O menu do iPhone pode devolver o foco ao editor com um pequeno atraso.
    const open = () => {
      this.manual = manual;
      this.app.workspace.editorSuggest?.trigger?.(editor, this.app.workspace.getActiveFile(), true);
      if (this.isOpen) return;
      this.manual = null;
      if (++tries < 10) window.setTimeout(open, 60);
      else this.dates.pickDate(editor, start, (date) =>
          this.dates.insert(editor, date, trigger, start, start, undefined, true)
        );
    };
    window.setTimeout(open, 0);
  }

  close() {
    super.close();
    this.manual = null;
  }

  onTrigger(cursor, editor) {
    if (this.manual) {
      const { trigger, start } = this.manual;
      const typed = cursor.line === start.line && cursor.ch >= start.ch ? editor.getRange(start, cursor) : null;
      if (typed !== null && this.dates.suggestions(typed).length) return { start, end: cursor, query: trigger + typed };
      this.manual = null;
    }
    const { atEnabled, ampEnabled } = this.dates.settings;
    const match = editor.getLine(cursor.line).slice(0, cursor.ch).match(TRIGGER);
    if (!match) return null;
    const [, trigger, query] = match;
    if (trigger === "@" ? !atEnabled : !ampEnabled) return null;
    if (trigger === "&" && typeof editor.getCodeBlockLanguage === "function" && editor.getCodeBlockLanguage() !== null)
      return null;
    // Sem opções, devolve null para que outro plugin possa responder ao mesmo gatilho.
    if (!this.dates.suggestions(query).length) return null;
    return {
      start: { line: cursor.line, ch: cursor.ch - query.length - 1 },
      end: cursor,
      query: trigger + query,
    };
  }

  getSuggestions({ query }) {
    return this.dates.suggestions(query.slice(1));
  }

  renderSuggestion({ label, date, format }, el) {
    el.addClass("insdt-item");
    el.createSpan({ text: label });
    if (date) el.createSpan({ cls: "insdt-date", text: this.dates.format(date, format) });
    else setIcon(el.createSpan({ cls: "insdt-date" }), "calendar");
  }

  selectSuggestion({ date, format }) {
    const { context, manual } = this;
    this.close();
    if (!context) return;
    const { editor, start, end, query } = context;
    const insert = (d) => {
      // A nota pode ter mudado com o calendário aberto: só troca se o gatilho ainda estiver lá.
      const intact = editor.getRange(start, end) === (manual ? query.slice(1) : query);
      const at = editor.getCursor();
      this.dates.insert(editor, d, query[0], intact ? start : at, intact ? end : at, format, manual ? true : undefined);
    };
    if (date) insert(date);
    else this.dates.pickDate(editor, start, insert);
  }
}

class Ajustes extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl, plugin } = this;
    const { settings } = plugin;
    containerEl.empty();
    const add = (name, desc) => new Setting(containerEl).setName(name).setDesc(desc);
    const save = (key, map = (v) => v) => async (value) => {
      settings[key] = map(value);
      await plugin.saveData(settings);
    };

    add("Inserir data com @", "Mostra as opções de data ao digitar @.").addToggle((t) =>
      t.setValue(settings.atEnabled).onChange(save("atEnabled"))
    );
    add("Inserir data e linha com &", "Igual ao @, com o texto abaixo acrescentado depois da data.").addToggle((t) =>
      t.setValue(settings.ampEnabled).onChange(save("ampEnabled"))
    );
    add("Texto acrescentado pelo &", "Vai na linha seguinte à data.").addText((t) =>
      t.setPlaceholder(DEFAULTS.suffix).setValue(settings.suffix).onChange(save("suffix"))
    );
    add("Linha em branco antes do texto", "Deixa uma linha vazia entre a data e o texto acrescentado pelo &.").addToggle((t) =>
      t.setValue(settings.blankLine).onChange(save("blankLine"))
    );

    add("Linha acima da data com &", "Ao digitar &, deixa uma linha vazia acima da data, com o cursor nela. No botão da barra é sempre assim.").addToggle((t) =>
      t.setValue(settings.lineAbove).onChange(save("lineAbove"))
    );
    add("Seção do Log", "Título onde o botão registra a data. Se a nota não tiver, é criado no fim.").addText((t) =>
      t.setPlaceholder(DEFAULTS.logHeading).setValue(settings.logHeading).onChange(save("logHeading"))
    );

    const format = add("Formato da data", "");
    const preview = () => format.setDesc(`Exemplo: ${plugin.format(moment())}`);
    preview();
    format.addText((t) =>
      t.setPlaceholder(DEFAULTS.format).setValue(settings.format).onChange(async (v) => {
        await save("format")(v);
        preview();
      })
    );

    add("Idioma das opções", "Digitar em inglês ou português funciona nos dois casos.").addDropdown((d) =>
      d.addOptions({ pt: "Português", en: "English" }).setValue(settings.language).onChange(save("language"))
    );
  }
}
