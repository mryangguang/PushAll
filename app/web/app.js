/* PushAll 消息中心 · 前端逻辑（Vue 3，无需构建） */
const { createApp } = Vue;

const api = async (path, options = {}) => {
  const opts = { ...options, headers: { ...(options.headers || {}) } };
  if (!(opts.body instanceof FormData) && opts.body !== undefined && !opts.headers["Content-Type"]) {
    opts.headers["Content-Type"] = "application/json";
  }
  opts.cache = "no-store";
  const res = await fetch(path, opts);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = { detail: text }; }
  if (!res.ok) {
    const detail = data && data.detail ? (typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail)) : `HTTP ${res.status}`;
    throw new Error(detail);
  }
  return data;
};

const clone = (obj) => JSON.parse(JSON.stringify(obj));

const SchemaForm = {
  props: {
    schema: { type: Object, default: () => ({}) },
    modelValue: { type: Object, default: () => ({}) }
  },
  emits: ["update:modelValue"],
  computed: {
    fields() {
      return Object.entries((this.schema && this.schema.properties) || {}).map(([key, spec]) => ({ key, ...spec }));
    },
    required() {
      return (this.schema && this.schema.required) || [];
    }
  },
  methods: {
    isRequired(key) { return this.required.includes(key); },
    widget(f) {
      const ui = f["x-ui"] || {};
      if (ui.widget) return ui.widget;
      if (f.enum) return "select";
      if (f.type === "boolean") return "switch";
      if (f.type === "integer" || f.type === "number") return "number";
      return "text";
    },
    val(key) {
      const v = this.modelValue ? this.modelValue[key] : undefined;
      return v === undefined || v === null ? "" : v;
    },
    set(key, value) {
      this.$emit("update:modelValue", { ...this.modelValue, [key]: value });
    },
    inputType(f) {
      const w = this.widget(f);
      if (w === "password") return "password";
      if (w === "number") return "number";
      return "text";
    },
    placeholder(f) { return (f["x-ui"] || {}).placeholder || ""; },
    isSwitch(f) { return this.widget(f) === "switch"; },
    isCode(f) { const w = this.widget(f); return w === "code" || w === "textarea"; }
  },
  template: `
    <div class="schema-form">
      <div class="field" v-for="f in fields" :key="f.key" :class="{ 'field-wide': isCode(f) }">
        <label v-if="!isSwitch(f)">{{ f.title || f.key }}<span class="req" v-if="isRequired(f.key)">*</span></label>

        <select v-if="widget(f) === 'select'" :value="val(f.key)" @change="set(f.key, $event.target.value)">
          <option v-for="opt in f.enum" :key="opt" :value="opt">{{ opt }}</option>
        </select>

        <textarea
          v-else-if="isCode(f)"
          class="code"
          :rows="(f['x-ui'] || {}).rows || 4"
          :value="val(f.key)"
          :placeholder="placeholder(f)"
          @input="set(f.key, $event.target.value)"></textarea>

        <label v-else-if="isSwitch(f)" class="switch-line">
          <span class="switch"><input type="checkbox" :checked="!!modelValue[f.key]" @change="set(f.key, $event.target.checked)"><i></i></span>
          <span>{{ f.title || f.key }}</span>
        </label>

        <input
          v-else
          :type="inputType(f)"
          :value="val(f.key)"
          :placeholder="placeholder(f)"
          @input="set(f.key, widget(f) === 'number' ? ($event.target.value === '' ? '' : Number($event.target.value)) : $event.target.value)">

        <div class="help" v-if="f.description">{{ f.description }}</div>
      </div>
    </div>`
};

const app = createApp({
  data() {
    return {
      view: "scenarios",
      loading: false,
      meta: {},
      plugins: [],
      sources: [],
      channels: [],
      templates: [],
      scenarios: [],
      runs: [],
      current: null,
      step: "basic",
      scenarioFilter: "",
      moreOpen: false,
      running: false,
      sourceTest: null,
      sourceTesting: false,
      weekdayNames: ["周一", "周二", "周三", "周四", "周五", "周六", "周日"],
      pluginSettingsCache: {},
      nextRuns: [],
      runFilter: null,
      modal: null,
      previewResult: null,
      runDetail: null,
      updateInfo: null,
      updateChecking: false,
      updateProxy: { enabled: false, type: "http", host: "127.0.0.1", port: 1080, username: "", password: "", has_password: false },
      autostart: { supported: false, enabled: false, command: "" },
      autostartBusy: false,
      aiModels: [],
      aiSettings: { default_model_id: null, fallback_model_id: null },
      uiTheme: "system",
      proxyTesting: false,
      proxyTest: null,
      maskMouseDown: false,
      toast: null,
      _toastTimer: null,
      _runsTimer: null,
      navs: [
        { key: "scenarios", label: "消息场景", icon: "◈" },
        { key: "sources", label: "数据源", icon: "▤" },
        { key: "templates", label: "模板", icon: "✎" },
        { key: "channels", label: "渠道", icon: "➤" },
        { key: "plugins", label: "插件", icon: "⬡" },
        { key: "runs", label: "运行记录", icon: "◷" },
        { key: "settings", label: "设置", icon: "⚙" }
      ],
      stepTabs: [
        { key: "basic", label: "基本" },
        { key: "source", label: "数据源" },
        { key: "template", label: "模板" },
        { key: "push", label: "推送" },
        { key: "schedule", label: "调度" }
      ],
      scheduleModes: [
        { value: "manual", label: "手动", desc: "只在你点击时运行" },
        { value: "cron", label: "定时", desc: "按 cron 周期自动运行" },
        { value: "webhook", label: "外部调用", desc: "由其他系统 POST 触发" }
      ],
      cronPresets: [
        { label: "每天 09:00", expr: "0 9 * * *" },
        { label: "每小时", expr: "0 * * * *" },
        { label: "工作日 18:00", expr: "0 18 * * 1-5" },
        { label: "每周一 09:00", expr: "0 9 * * 1" },
        { label: "每月 1 号 09:00", expr: "0 9 1 * *" }
      ]
    };
  },

  computed: {
    pageTitle() {
      const map = {
        scenarios: "消息场景",
        sources: "数据源",
        templates: "模板",
        channels: "渠道",
        plugins: "插件",
        runs: "运行记录",
        settings: "设置"
      };
      return map[this.view] || "PushAll";
    },
    pageSubtitle() {
      const map = {
        scenarios: "取数 → 模板 → 推送，一个场景就是一条完整链路",
        sources: "可复用的数据库连接与接口配置",
        templates: "消息标题与 Markdown 正文",
        channels: "钉钉群机器人与邮箱",
        plugins: "扩展数据来源和下游系统",
        runs: "每次执行的全链路结果",
        settings: "运行信息与配置备份"
      };
      return map[this.view] || "";
    },
    filteredScenarios() {
      const q = this.scenarioFilter.trim().toLowerCase();
      if (!q) return this.scenarios;
      return this.scenarios.filter((s) => (s.name + " " + (s.description || "")).toLowerCase().includes(q));
    },
    failedCount() {
      return this.runs.filter((r) => r.status === "failed").length;
    },
    hookUrl() {
      return this.current && this.current.id ? `${location.origin}/api/hooks/${this.current.id}` : "";
    },
    modalPlugin() {
      if (!this.modal || !this.modal.item) return null;
      return this.plugins.find((p) => p.id === this.modal.item.plugin_id) || null;
    }
  },

  watch: {
    runFilter() {
      if (this.view === "runs") this.loadRuns();
    }
  },

  methods: {
    /* ---------- 基础 ---------- */
    async refreshAll(retry = 0) {
      this.loading = true;
      try {
        const [meta, plugins, sources, channels, templates, scenarios] = await Promise.all([
          api("/api/meta"), api("/api/plugins"), api("/api/sources"),
          api("/api/channels"), api("/api/templates"), api("/api/scenarios")
        ]);
        this.meta = meta;
        this.plugins = plugins;
        this.sources = sources;
        this.channels = channels;
        this.templates = templates;
        this.scenarios = scenarios;
        if (this.current && this.current.id) {
          const fresh = scenarios.find((s) => s.id === this.current.id);
          if (fresh) this.current = clone(fresh);
        }
      } catch (e) {
        // 更新重启后服务可能还在收尾，自动重试，避免页面空白
        if (retry < 3) {
          setTimeout(() => this.refreshAll(retry + 1), 1000 * (retry + 1));
          return;
        }
        this.toastMsg("加载失败：" + e.message, "bad");
      } finally {
        this.loading = false;
      }
    },

    async refreshCurrent() {
      if (this.view === "runs") return this.loadRuns(true);
      if (this.view === "settings") return this.loadUpdateProxy();
      return this.refreshAll();
    },

    startRunsAutoRefresh() {
      this.stopRunsAutoRefresh();
      this._runsTimer = setInterval(() => {
        if (this.view !== "runs" || document.hidden) return;
        this.loadRuns(false);
      }, 5000);
    },

    stopRunsAutoRefresh() {
      if (this._runsTimer) {
        clearInterval(this._runsTimer);
        this._runsTimer = null;
      }
    },

    go(view) {
      this.view = view;
      this.moreOpen = false;
      if (view === "runs") {
        this.loadRuns();
        this.startRunsAutoRefresh();
      } else {
        this.stopRunsAutoRefresh();
      }
      if (view === "settings") {
        this.loadUpdateProxy();
        this.loadAutostart();
        this.loadAi();
      }
      if (view === "plugins" && !this.plugins.length) this.refreshAll();
    },

    toastMsg(text, type = "ok") {
      this.toast = { text, type };
      clearTimeout(this._toastTimer);
      this._toastTimer = setTimeout(() => { this.toast = null; }, 3200);
    },

    pluginName(id) {
      const p = this.plugins.find((x) => x.id === id);
      return p ? p.name : id || "未知插件";
    },
    pluginIcon(icon) {
      const map = { database: "▤", globe: "◍", file: "▦", dingtalk: "✆", mail: "✉", webhook: "⇢" };
      return map[icon] || "⬡";
    },
    pluginsByType(type) {
      return this.plugins.filter((p) => p.type === type && !p.error);
    },
    statusClass(status) {
      return { success: "success", failed: "failed", partial: "warning", skipped: "muted", busy: "blue" }[status] || "muted";
    },
    statusText(status) {
      return { success: "成功", failed: "失败", partial: "部分成功", skipped: "已跳过", busy: "运行中" }[status] || "未运行";
    },
    triggerText(trigger) {
      return { manual: "手动", cron: "定时", webhook: "外部", preview: "预览" }[trigger] || trigger;
    },
    scheduleText(s) {
      if (s.schedule_mode === "cron") return "cron " + s.cron;
      if (s.schedule_mode === "webhook") return "外部调用";
      return "手动";
    },
    pretty(obj) {
      try { return typeof obj === "string" ? obj : JSON.stringify(obj, null, 2); } catch (e) { return String(obj); }
    },
    prettyDetail(detail) {
      try { return JSON.stringify(JSON.parse(detail || "{}"), null, 2); } catch (e) { return detail || ""; }
    },
    closeModal() { this.modal = null; this.previewResult = null; this.runDetail = null; },

    scheduleMaskReset() {
      // mouseup 先于 click；延迟重置，保证 click.self 仍能读到本次的按下状态
      setTimeout(() => { this.maskMouseDown = false; }, 0);
    },

    onMaskClick() {
      if (!this.maskMouseDown) return;
      this.maskMouseDown = false;
      this.closeModal();
    },
    ask(title, message, onOk) {
      this.modal = { type: "confirm", title, message, onOk };
    },
    confirmOk() {
      const callback = this.modal ? this.modal.onOk : null;
      this.modal = null;
      if (typeof callback === "function") callback();
    },
    copyText(text) {
      navigator.clipboard.writeText(text).then(
        () => this.toastMsg("已复制"),
        () => this.toastMsg("复制失败，请手动复制", "bad")
      );
    },

    /* ---------- 场景 ---------- */
    hourList() {
      const raw = this.current && this.current.options ? this.current.options.send_hours : null;
      if (!Array.isArray(raw)) return Array.from({ length: 24 }, (_, i) => i);
      return raw.map(Number);
    },
    dayList() {
      const raw = this.current && this.current.options ? this.current.options.send_weekdays : null;
      if (!Array.isArray(raw)) return [1, 2, 3, 4, 5, 6, 7];
      return raw.map(Number);
    },
    hourChecked(h) { return this.hourList().includes(h); },
    dayChecked(d) { return this.dayList().includes(d); },
    setHours(list) {
      const uniq = [...new Set(list)].filter((h) => h >= 0 && h <= 23).sort((a, b) => a - b);
      const opts = { ...(this.current.options || {}) };
      if (uniq.length === 24) delete opts.send_hours;
      else opts.send_hours = uniq;
      this.current.options = opts;
    },
    setDays(list) {
      const uniq = [...new Set(list)].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
      const opts = { ...(this.current.options || {}) };
      if (uniq.length === 7) delete opts.send_weekdays;
      else opts.send_weekdays = uniq;
      this.current.options = opts;
    },
    toggleHour(h, on) {
      const set = new Set(this.hourList());
      if (!on && set.size === 1) return this.toastMsg("至少保留 1 个小时，否则不会推送", "bad");
      on ? set.add(h) : set.delete(h);
      this.setHours([...set]);
    },
    toggleDay(d, on) {
      const set = new Set(this.dayList());
      if (!on && set.size === 1) return this.toastMsg("至少保留 1 天，否则不会推送", "bad");
      on ? set.add(d) : set.delete(d);
      this.setDays([...set]);
    },
    setAllHours() { this.setHours(Array.from({ length: 24 }, (_, i) => i)); },
    setAllDays() { this.setDays([1, 2, 3, 4, 5, 6, 7]); },
    presetHours(start, end) {
      // 按钮写 9:00-18:00 时，选中的是 9~17 点
      this.setHours(Array.from({ length: Math.max(1, end - start) }, (_, i) => start + i));
    },
    presetWorkdays() { this.setDays([1, 2, 3, 4, 5]); },
    presetWeekend() { this.setDays([6, 7]); },
    sendWindowText() {
      const hours = this.hourList().slice().sort((a, b) => a - b);
      const days = this.dayList().slice().sort((a, b) => a - b);
      const dayText = days.length === 7 ? "每天" : days.map((d) => this.weekdayNames[d - 1]).join("、");
      return `${dayText} ${this.hourRangeText(hours)} 推送`;
    },
    hourRangeText(hours) {
      if (!hours.length) return "不推送";
      if (hours.length === 24) return "全天";
      const parts = [];
      let start = hours[0];
      let prev = hours[0];
      for (const h of hours.slice(1)) {
        if (h === prev + 1) { prev = h; continue; }
        parts.push(start === prev ? `${start}:00` : `${start}:00-${prev + 1}:00`);
        start = prev = h;
      }
      parts.push(start === prev ? `${start}:00` : `${start}:00-${prev + 1}:00`);
      return parts.join("、");
    },

    newScenario() {
      this.current = {
        id: null,
        name: "新场景",
        description: "",
        enabled: true,
        source_id: null,
        template_id: null,
        channel_ids: [],
        schedule_mode: "manual",
        cron: "0 9 * * *",
        options: { send_when_empty: false, retry: 1 },
        last_run_at: "",
        last_status: ""
      };
      this.step = "basic";
      this.sourceTest = null;
      this.nextRuns = [];
      this.moreOpen = false;
    },

    selectScenario(id, keepStep = false) {
      const found = this.scenarios.find((s) => s.id === id);
      if (!found) return;
      this.current = clone(found);
      if (!this.current.options) this.current.options = { send_when_empty: false, retry: 1 };
      if (!this.current.channel_ids) this.current.channel_ids = [];
      if (!keepStep) this.step = "basic";
      this.sourceTest = null;
      this.nextRuns = [];
      this.moreOpen = false;
    },

    scenarioPayload() {
      return {
        name: (this.current.name || "").trim(),
        description: this.current.description || "",
        enabled: !!this.current.enabled,
        source_id: this.current.source_id || null,
        template_id: this.current.template_id || null,
        channel_ids: this.current.channel_ids || [],
        schedule_mode: this.current.schedule_mode || "manual",
        cron: this.current.cron || "",
        options: this.current.options || {}
      };
    },

    async saveScenario() {
      if (!this.current) return;
      if (!(this.current.name || "").trim()) return this.toastMsg("请填写场景名称", "bad");
      const opts = this.current.options || {};
      if (Array.isArray(opts.send_hours) && opts.send_hours.length === 0) return this.toastMsg("推送时间至少选择 1 个小时", "bad");
      if (Array.isArray(opts.send_weekdays) && opts.send_weekdays.length === 0) return this.toastMsg("推送星期至少选择 1 天", "bad");
      try {
        const payload = this.scenarioPayload();
        const saved = this.current.id
          ? await api(`/api/scenarios/${this.current.id}`, { method: "PUT", body: JSON.stringify(payload) })
          : await api("/api/scenarios", { method: "POST", body: JSON.stringify(payload) });
        await this.refreshAll();
        this.selectScenario(saved.id, true);
        this.toastMsg("场景已保存");
      } catch (e) {
        this.toastMsg("保存失败：" + e.message, "bad");
      }
    },

    async previewScenario() {
      if (!this.current || !this.current.id) return this.toastMsg("请先保存场景", "bad");
      try {
        this.previewResult = await api(`/api/scenarios/${this.current.id}/preview`, { method: "POST", body: "{}" });
        this.modal = { type: "preview" };
      } catch (e) {
        this.toastMsg("预览失败：" + e.message, "bad");
      }
    },

    async runScenario() {
      if (!this.current || !this.current.id) return this.toastMsg("请先保存场景", "bad");
      await this.runScenarioById(this.current.id);
    },

    async runScenarioById(id) {
      this.running = true;
      try {
        const res = await api(`/api/scenarios/${id}/run`, { method: "POST" });
        await this.refreshAll();
        await this.loadRuns();
        if (res.status === "success" || res.status === "skipped") {
          this.toastMsg(res.message || "执行完成");
        } else {
          this.toastMsg(res.message || "执行失败", "bad");
          if (res.run_id) await this.openRun(res.run_id);
        }
      } catch (e) {
        this.toastMsg("执行失败：" + e.message, "bad");
      } finally {
        this.running = false;
      }
    },

    async duplicateScenario() {
      if (!this.current || !this.current.id) return;
      try {
        const created = await api(`/api/scenarios/${this.current.id}/duplicate`, { method: "POST" });
        await this.refreshAll();
        this.selectScenario(created.id);
        this.toastMsg("已复制，副本默认停用");
      } catch (e) {
        this.toastMsg("复制失败：" + e.message, "bad");
      }
    },

    async duplicateConfig(kind, item) {
      const path = kind === "source" ? "sources" : "channels";
      try {
        const created = await api(`/api/${path}/${item.id}/duplicate`, { method: "POST" });
        await this.refreshAll();
        this.toastMsg("已复制，可直接修改名称");
        this.openConfigModal(kind, created);
      } catch (e) {
        this.toastMsg("复制失败：" + e.message, "bad");
      }
    },

    async duplicateTemplate(t) {
      try {
        const created = await api(`/api/templates/${t.id}/duplicate`, { method: "POST" });
        await this.refreshAll();
        this.toastMsg("已复制，可直接修改内容");
        this.openTemplate(created.id);
      } catch (e) {
        this.toastMsg("复制失败：" + e.message, "bad");
      }
    },

    removeScenario() {
      if (!this.current || !this.current.id) return;
      const id = this.current.id;
      this.ask("删除场景", `确定删除「${this.current.name}」？运行记录也会一并删除。`, async () => {
        try {
          await api(`/api/scenarios/${id}`, { method: "DELETE" });
          this.current = null;
          await this.refreshAll();
          this.toastMsg("已删除");
        } catch (e) { this.toastMsg("删除失败：" + e.message, "bad"); }
      });
    },

    async testCurrentSource() {
      const src = this.sources.find((s) => s.id === this.current.source_id);
      if (!src) return;
      this.sourceTesting = true;
      this.sourceTest = null;
      try {
        this.sourceTest = await api("/api/sources/test", {
          method: "POST",
          body: JSON.stringify({ plugin_id: src.plugin_id, config: src.config })
        });
      } catch (e) {
        this.sourceTest = { ok: false, message: e.message, rows: [] };
      } finally {
        this.sourceTesting = false;
      }
    },

    async checkCron() {
      try {
        const res = await api("/api/cron/next?expr=" + encodeURIComponent(this.current.cron || ""));
        this.nextRuns = res.next || [];
      } catch (e) {
        this.nextRuns = [];
        this.toastMsg("cron 不合法：" + e.message, "bad");
      }
    },

    /* ---------- 数据源 / 渠道 ---------- */
    async openConfigModal(kind, item = null) {
      const type = kind === "source" ? "source" : "sink";
      const list = this.pluginsByType(type);
      const base = item ? clone(item) : { id: null, name: "", plugin_id: (list[0] || {}).id || "", config: {} };
      if (kind === "source") {
        base.ai = {
          enabled: false, model_id: null, instruction: "", columns: "",
          failure_policy: "notify_error", error_template_id: null, save_raw: false, retry: 1,
          ...(base.ai || {})
        };
      }
      this.modal = { type: kind, item: base, test: null, testing: false, aiPreview: null, aiTesting: false };
      const plugin = this.plugins.find((p) => p.id === base.plugin_id);
      if (!plugin) return;
      const saved = item ? item.config || {} : {};
      const config = await this.withPluginDefaults(plugin, saved);
      if (this.modal && this.modal.item === base) this.modal.item.config = config;
    },

    async fetchPluginSettings(pluginId) {
      if (Object.prototype.hasOwnProperty.call(this.pluginSettingsCache, pluginId)) {
        return this.pluginSettingsCache[pluginId];
      }
      let settings = {};
      try {
        const data = await api(`/api/plugins/${encodeURIComponent(pluginId)}/settings`);
        settings = data.config || {};
      } catch (e) {
        settings = {};
      }
      this.pluginSettingsCache[pluginId] = settings;
      return settings;
    },

    // 表单默认值 = schema 默认值 + 插件页设置；已保存的非空值优先（不会被覆盖）
    async withPluginDefaults(plugin, saved) {
      const merged = this.defaultConfig(plugin);
      if (plugin && plugin.has_settings) {
        Object.assign(merged, await this.fetchPluginSettings(plugin.id));
      }
      Object.entries(saved || {}).forEach(([key, value]) => {
        if (value === null || value === undefined || value === "") return;
        merged[key] = value;
      });
      return merged;
    },

    defaultConfig(plugin) {
      const cfg = {};
      const props = (plugin && plugin.schema && plugin.schema.properties) || {};
      Object.entries(props).forEach(([key, spec]) => {
        if (spec.default !== undefined) cfg[key] = spec.default;
        else if (spec.type === "boolean") cfg[key] = false;
        else cfg[key] = "";
      });
      return cfg;
    },

    async onModalPluginChange() {
      const p = this.modalPlugin;
      this.modal.test = null;
      this.modal.item.config = p ? await this.withPluginDefaults(p, {}) : {};
    },

    async testModal() {
      if (!this.modal || !this.modal.item) return;
      const isSource = this.modal.type === "source";
      this.modal.testing = true;
      try {
        const res = await api(isSource ? "/api/sources/test" : "/api/channels/test", {
          method: "POST",
          body: JSON.stringify({ plugin_id: this.modal.item.plugin_id, config: this.modal.item.config })
        });
        this.modal.test = res;
      } catch (e) {
        this.modal.test = { ok: false, message: e.message, rows: [] };
      } finally {
        this.modal.testing = false;
      }
    },

    async quickTest(kind, item) {
      await this.openConfigModal(kind, item);
      await this.testModal();
    },

    async saveModal() {
      const m = this.modal;
      if (!m || !m.item) return;
      if (!(m.item.name || "").trim()) return this.toastMsg("请填写名称", "bad");
      if (!m.item.plugin_id) return this.toastMsg("请选择插件", "bad");
      const isSource = m.type === "source";
      const body = { name: m.item.name.trim(), plugin_id: m.item.plugin_id, config: m.item.config || {} };
      if (isSource) body.ai = m.item.ai || {};
      try {
        if (m.item.id) {
          await api((isSource ? "/api/sources/" : "/api/channels/") + m.item.id, { method: "PUT", body: JSON.stringify(body) });
        } else {
          await api(isSource ? "/api/sources" : "/api/channels", { method: "POST", body: JSON.stringify(body) });
        }
        this.modal = null;
        await this.refreshAll();
        this.toastMsg("已保存");
      } catch (e) {
        this.toastMsg("保存失败：" + e.message, "bad");
      }
    },

    removeConfig(kind, item) {
      const isSource = kind === "source";
      this.ask("删除确认", `确定删除「${item.name}」？`, async () => {
        try {
          await api((isSource ? "/api/sources/" : "/api/channels/") + item.id, { method: "DELETE" });
          await this.refreshAll();
          this.toastMsg("已删除");
        } catch (e) { this.toastMsg("删除失败：" + e.message, "bad"); }
      });
    },

    /* ---------- 模板 ---------- */
    openTemplate(id) {
      const found = id ? this.templates.find((t) => t.id === id) : null;
      this.modal = {
        type: "template",
        item: found ? clone(found) : {
          id: null,
          name: "新模板",
          title_tpl: "{{ scenario.name }}（{{ count }} 条）",
          body_tpl: "### {{ scenario.name }}\n> {{ run.started_at }} · 共 {{ count }} 条\n\n{{ rows | md_table }}"
        },
        sample: JSON.stringify([
          { "店铺": "BJ001", "库存": 3, "安全库存": 10 },
          { "店铺": "BJ002", "库存": 7, "安全库存": 12 }
        ], null, 2),
        preview: null
      };
    },

    async previewTemplate() {
      try {
        const rows = JSON.parse(this.modal.sample || "[]");
        this.modal.preview = await api("/api/templates/preview", {
          method: "POST",
          body: JSON.stringify({
            title_tpl: this.modal.item.title_tpl,
            body_tpl: this.modal.item.body_tpl,
            rows
          })
        });
      } catch (e) {
        this.toastMsg("预览失败：" + e.message, "bad");
      }
    },

    async saveTemplate() {
      const m = this.modal;
      if (!m || !m.item || !(m.item.name || "").trim()) return this.toastMsg("请填写模板名称", "bad");
      const body = { name: m.item.name.trim(), title_tpl: m.item.title_tpl || "", body_tpl: m.item.body_tpl || "" };
      try {
        if (m.item.id) await api(`/api/templates/${m.item.id}`, { method: "PUT", body: JSON.stringify(body) });
        else await api("/api/templates", { method: "POST", body: JSON.stringify(body) });
        this.modal = null;
        await this.refreshAll();
        this.toastMsg("模板已保存");
      } catch (e) {
        this.toastMsg("保存失败：" + e.message, "bad");
      }
    },

    removeTemplate(t) {
      this.ask("删除模板", `确定删除「${t.name}」？`, async () => {
        try {
          await api(`/api/templates/${t.id}`, { method: "DELETE" });
          await this.refreshAll();
          this.toastMsg("已删除");
        } catch (e) { this.toastMsg("删除失败：" + e.message, "bad"); }
      });
    },

    /* ---------- 运行记录 ---------- */
    async loadRuns(notify = false) {
      try {
        const q = this.runFilter ? `?scenario_id=${this.runFilter}&limit=100` : "?limit=100";
        this.runs = await api(`/api/runs${q}&_t=${Date.now()}`);
        if (notify === true) this.toastMsg(`已刷新，共 ${this.runs.length} 条`);
      } catch (e) {
        this.toastMsg("加载运行记录失败：" + e.message, "bad");
      }
    },

    async openRun(id) {
      try {
        this.runDetail = await api(`/api/runs/${id}`);
        this.modal = { type: "run" };
      } catch (e) {
        this.toastMsg("加载详情失败：" + e.message, "bad");
      }
    },

    async rerun() {
      if (!this.runDetail) return;
      const scenarioId = this.runDetail.scenario_id;
      this.modal = null;
      await this.runScenarioById(scenarioId);
    },

    /* ---------- 插件 ---------- */
    pluginHasSettings(p) {
      return !!(p.schema && p.schema.properties && Object.keys(p.schema.properties).length);
    },

    async openPluginSettings(p) {
      const cfg = this.defaultConfig(p);
      this.modal = { type: "plugin", item: { id: p.id, name: p.name, type: p.type, schema: p.schema, config: cfg } };
      try {
        const data = await api(`/api/plugins/${encodeURIComponent(p.id)}/settings`);
        if (this.modal && this.modal.type === "plugin") {
          this.modal.item.config = { ...cfg, ...(data.config || {}) };
        }
      } catch (e) {
        this.toastMsg("读取插件设置失败：" + e.message, "bad");
      }
    },

    async savePluginSettings() {
      const m = this.modal;
      if (!m || !m.item) return;
      try {
        await api(`/api/plugins/${encodeURIComponent(m.item.id)}/settings`, {
          method: "PUT",
          body: JSON.stringify({ config: m.item.config || {} })
        });
        this.pluginSettingsCache[m.item.id] = { ...(m.item.config || {}) };
        this.modal = null;
        await this.refreshAll();
        this.toastMsg("插件设置已保存");
      } catch (e) {
        this.toastMsg("保存失败：" + e.message, "bad");
      }
    },

    clearPluginSettings() {
      const m = this.modal;
      if (!m || !m.item) return;
      this.ask("清空插件设置", `确定清空「${m.item.name}」的插件设置？各数据源自己填写的配置不受影响。`, async () => {
        try {
          await api(`/api/plugins/${encodeURIComponent(m.item.id)}/settings`, { method: "DELETE" });
          delete this.pluginSettingsCache[m.item.id];
          const plugin = this.plugins.find((x) => x.id === m.item.id) || { schema: m.item.schema };
          m.item.config = this.defaultConfig(plugin);
          m.test = null;
          await this.refreshAll();
          this.toastMsg("插件设置已清空");
        } catch (e) {
          this.toastMsg("清空失败：" + e.message, "bad");
        }
      });
    },

    async testPlugin() {
      const m = this.modal;
      if (!m || !m.item) return;
      m.testing = true;
      try {
        const isSource = m.item.type === "source";
        const res = await api(isSource ? "/api/sources/test" : "/api/channels/test", {
          method: "POST",
          body: JSON.stringify({ plugin_id: m.item.id, config: m.item.config || {} })
        });
        m.test = res;
      } catch (e) {
        m.test = { ok: false, message: e.message, rows: [] };
      } finally {
        m.testing = false;
      }
    },

    pickPluginZip() { this.$refs.zipInput.click(); },

    async installPlugin(event) {
      const file = event.target.files[0];
      if (!file) return;
      const form = new FormData();
      form.append("file", file);
      try {
        await api("/api/plugins/install", { method: "POST", body: form });
        await this.refreshAll();
        this.toastMsg("插件已安装");
      } catch (e) {
        this.toastMsg("安装失败：" + e.message, "bad");
      } finally {
        event.target.value = "";
      }
    },

    async togglePlugin(p, enabled) {
      try {
        await api(`/api/plugins/${p.id}/enabled`, { method: "POST", body: JSON.stringify({ enabled }) });
        await this.refreshAll();
        this.toastMsg(enabled ? "插件已启用" : "插件已禁用");
      } catch (e) {
        this.toastMsg("操作失败：" + e.message, "bad");
      }
    },

    uninstallPlugin(p) {
      this.ask("卸载插件", `确定卸载「${p.name}」？插件目录会被删除。`, async () => {
        try {
          await api(`/api/plugins/${p.id}`, { method: "DELETE" });
          await this.refreshAll();
          this.toastMsg("插件已卸载");
        } catch (e) { this.toastMsg("卸载失败：" + e.message, "bad"); }
      });
    },

    /* ---------- 设置 ---------- */
    async exportData() {
      try {
        const res = await api("/api/export/file", { method: "POST" });
        this.modal = { type: "export", path: res.path, name: res.name };
      } catch (e) {
        // 兜底：服务端写文件失败时，走浏览器下载
        try {
          const data = await api("/api/export");
          const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          const d = new Date();
          const pad = (n) => String(n).padStart(2, "0");
          a.href = url;
          a.download = `pushall-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 3000);
          this.toastMsg("已开始下载到浏览器默认下载目录");
        } catch (e2) {
          this.toastMsg("导出失败：" + e2.message, "bad");
        }
      }
    },

    pickImport() { this.$refs.importInput.click(); },

    applyTheme(mode) {
      const m = ["light", "dark", "system"].includes(mode) ? mode : "system";
      this.uiTheme = m;
      const dark = !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
      document.documentElement.dataset.theme = m === "system" ? (dark ? "dark" : "light") : m;
      document.documentElement.dataset.themeMode = m;
      try { localStorage.setItem("pushall.theme", m); } catch (e) {}
    },

    async loadUiTheme() {
      try {
        const data = await api("/api/settings/ui");
        this.applyTheme(data.theme || "system");
      } catch (e) {
        // 旧版后端或离线时，用本地缓存的主题
        try { this.applyTheme(localStorage.getItem("pushall.theme") || "system"); } catch (e2) {}
      }
    },

    async saveUiTheme() {
      this.applyTheme(this.uiTheme);
      try {
        await api("/api/settings/ui", { method: "PUT", body: JSON.stringify({ theme: this.uiTheme }) });
        this.toastMsg("主题已切换");
      } catch (e) {
        this.toastMsg("保存主题失败：" + e.message, "bad");
      }
    },

    async loadAi() {
      try {
        const [models, settings] = await Promise.all([
          api("/api/ai/models"),
          api("/api/ai/settings")
        ]);
        this.aiModels = models;
        this.aiSettings = settings;
      } catch (e) {
        // 旧版后端无 AI 接口时静默忽略
      }
    },

    async saveAiSettings() {
      try {
        this.aiSettings = await api("/api/ai/settings", {
          method: "PUT",
          body: JSON.stringify({
            default_model_id: this.aiSettings.default_model_id || null,
            fallback_model_id: this.aiSettings.fallback_model_id || null
          })
        });
        this.toastMsg("AI 模型设置已保存");
      } catch (e) {
        this.toastMsg("保存失败：" + e.message, "bad");
      }
    },

    openAiModel(item = null) {
      const base = item
        ? { ...item, api_key: "" }
        : {
            id: null, name: "", preset: "internal", base_url: "", api_key: "", model: "",
            auth_type: "bearer", auth_header: "Authorization", auth_prefix: "Bearer ",
            extra_headers: "", temperature: 0, max_tokens: 2000, timeout: 30,
            verify_tls: true, json_mode: true, enabled: true
          };
      this.modal = { type: "ai_model", item: base, test: null, testing: false };
    },

    applyAiPreset() {
      const presets = {
        openai: "https://api.openai.com/v1",
        deepseek: "https://api.deepseek.com/v1",
        qwen: "https://dashscope.aliyuncs.com/compatible-mode/v1",
        ollama: "http://127.0.0.1:11434/v1"
      };
      const url = presets[this.modal.item.preset];
      if (url && !this.modal.item.base_url) this.modal.item.base_url = url;
    },

    async saveAiModel() {
      const m = this.modal;
      if (!m || !m.item) return;
      if (!(m.item.name || "").trim()) return this.toastMsg("请填写模型名称", "bad");
      if (!(m.item.base_url || "").trim()) return this.toastMsg("请填写 Base URL", "bad");
      if (!(m.item.model || "").trim()) return this.toastMsg("请填写模型名", "bad");
      try {
        if (m.item.id) {
          await api(`/api/ai/models/${m.item.id}`, { method: "PUT", body: JSON.stringify(m.item) });
        } else {
          await api("/api/ai/models", { method: "POST", body: JSON.stringify(m.item) });
        }
        this.modal = null;
        await this.loadAi();
        this.toastMsg("AI 模型已保存");
      } catch (e) {
        this.toastMsg("保存失败：" + e.message, "bad");
      }
    },

    deleteAiModel(item) {
      this.ask("删除 AI 模型", `确定删除「${item.name}」？被数据源使用的模型不能删除。`, async () => {
        try {
          await api(`/api/ai/models/${item.id}`, { method: "DELETE" });
          await this.loadAi();
          this.toastMsg("已删除");
        } catch (e) {
          this.toastMsg("删除失败：" + e.message, "bad");
        }
      });
    },

    async testAiModel(item) {
      try {
        const res = await api("/api/ai/test", { method: "POST", body: JSON.stringify({ config: item }) });
        this.toastMsg(res.ok ? res.message : "测试失败：" + res.message, res.ok ? "ok" : "bad");
      } catch (e) {
        this.toastMsg("测试失败：" + e.message, "bad");
      }
    },

    async testAiModelForm() {
      const m = this.modal;
      if (!m || !m.item) return;
      m.testing = true;
      m.test = null;
      try {
        m.test = await api("/api/ai/test", { method: "POST", body: JSON.stringify({ config: m.item }) });
      } catch (e) {
        m.test = { ok: false, message: e.message };
      } finally {
        m.testing = false;
      }
    },

    async testSourceAi() {
      const m = this.modal;
      if (!m || !m.item) return;
      m.aiTesting = true;
      m.aiPreview = null;
      try {
        m.aiPreview = await api("/api/ai/preview", {
          method: "POST",
          body: JSON.stringify({
            plugin_id: m.item.plugin_id,
            config: m.item.config || {},
            ai: m.item.ai || {},
            max_rows: 20
          })
        });
      } catch (e) {
        m.aiPreview = { ok: false, message: e.message };
      } finally {
        m.aiTesting = false;
      }
    },

    async loadAutostart() {
      try {
        this.autostart = await api("/api/settings/autostart");
      } catch (e) {
        // 服务模式或旧版后端时静默忽略
      }
    },

    async toggleAutostart(enabled) {
      if (this.autostartBusy) return;
      this.autostartBusy = true;
      try {
        this.autostart = await api("/api/settings/autostart", {
          method: "PUT",
          body: JSON.stringify({ enabled })
        });
        this.toastMsg(enabled ? "已开启：开机后自动在托盘运行" : "已关闭开机自启动");
      } catch (e) {
        this.toastMsg("设置失败：" + e.message, "bad");
        await this.loadAutostart();
      } finally {
        this.autostartBusy = false;
      }
    },

    async checkUpdate() {
      this.updateChecking = true;
      try {
        this.updateInfo = await api("/api/update/check");
      } catch (e) {
        this.updateInfo = { ok: false, error: e.message };
      } finally {
        this.updateChecking = false;
      }
    },

    async loadUpdateProxy() {
      try {
        this.updateProxy = await api("/api/settings/update-proxy");
      } catch (e) {
        // 保持默认值
      }
    },

    async persistProxy(silent = false) {
      try {
        const payload = { ...this.updateProxy };
        delete payload.has_password;
        this.updateProxy = await api("/api/settings/update-proxy", { method: "PUT", body: JSON.stringify(payload) });
        if (!silent) this.toastMsg("更新代理已保存");
        return true;
      } catch (e) {
        this.toastMsg("保存失败：" + e.message, "bad");
        return false;
      }
    },

    async onProxyToggle() {
      const ok = await this.persistProxy(true);
      if (ok) {
        this.toastMsg(this.updateProxy.enabled ? "更新代理已启用" : "更新代理已关闭");
      }

    },

    async saveUpdateProxy() {
      await this.persistProxy(false);
      this.proxyTest = null;
    },

    async testUpdateProxy() {
      this.proxyTesting = true;
      this.proxyTest = null;
      try {
        const payload = { ...this.updateProxy };
        delete payload.has_password;
        this.proxyTest = await api("/api/settings/update-proxy/test", { method: "POST", body: JSON.stringify(payload) });
        if (this.proxyTest && this.proxyTest.ok) {
          // 测试成功后自动落库，避免只测试未保存
          if (await this.persistProxy(true)) {
            this.toastMsg("连接成功，代理配置已自动保存");
          }
        }
      } catch (e) {
        this.proxyTest = { ok: false, message: e.message };
      } finally {
        this.proxyTesting = false;
      }
    },

    async installUpdate() {
      try {
        await api("/api/update/install", { method: "POST" });
        this.toastMsg("已开始下载更新，请留意桌面弹窗");
      } catch (e) {
        this.toastMsg("启动更新失败：" + e.message, "bad");
      }
    },

    async importData(event) {
      const file = event.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const data = JSON.parse(text);
        const res = await api("/api/import", { method: "POST", body: JSON.stringify(data) });
        await this.refreshAll();
        this.toastMsg(`导入完成：${res.scenarios} 个场景`);
      } catch (e) {
        this.toastMsg("导入失败：" + e.message, "bad");
      } finally {
        event.target.value = "";
      }
    }
  },

  beforeUnmount() {
    this.stopRunsAutoRefresh();
  },

  mounted() {
    this.refreshAll();
    this.loadUpdateProxy();
    this.loadAutostart();
    this.loadAi();
    this.loadUiTheme();
    if (window.matchMedia) {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const handler = () => {
        if (this.uiTheme === "system") this.applyTheme("system");
      };
      if (mq.addEventListener) mq.addEventListener("change", handler);
      else if (mq.addListener) mq.addListener(handler);
    }
  }
});

app.component("schema-form", SchemaForm);
app.mount("#app");






