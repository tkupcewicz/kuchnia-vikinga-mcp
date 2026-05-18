import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

const BASE = "https://panel.kuchniavikinga.pl";
const COMPANY = "kuchniavikinga";

const BASE_HEADERS: Record<string, string> = {
  accept: "application/json",
  "company-id": COMPANY,
  "x-launcher-type": "BROWSER_PANEL",
};

type Json = unknown;

export class KvClient {
  private cookie = "";

  constructor(
    private readonly email: string,
    private readonly password: string,
    private readonly sessionPath: string,
  ) {}

  async loadSession(): Promise<void> {
    try {
      this.cookie = (await readFile(this.sessionPath, "utf8")).trim();
    } catch {
      this.cookie = "";
    }
  }

  private async saveSession(): Promise<void> {
    await mkdir(dirname(this.sessionPath), { recursive: true });
    await writeFile(this.sessionPath, this.cookie, "utf8");
  }

  private mergeSetCookie(setCookies: string[]): void {
    const jar = new Map<string, string>();
    for (const pair of this.cookie.split("; ").filter(Boolean)) {
      const eq = pair.indexOf("=");
      jar.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
    for (const sc of setCookies) {
      const head = sc.split(";", 1)[0];
      const eq = head.indexOf("=");
      if (eq < 0) continue;
      const name = head.slice(0, eq).trim();
      const value = head.slice(eq + 1).trim();
      if (value === "" || /^(deleted|expired)$/i.test(value)) jar.delete(name);
      else jar.set(name, value);
    }
    this.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  }

  private async raw(path: string, init: RequestInit = {}): Promise<Response> {
    const headers: Record<string, string> = {
      ...BASE_HEADERS,
      ...((init.headers as Record<string, string> | undefined) ?? {}),
    };
    if (this.cookie) headers.cookie = this.cookie;
    const res = await fetch(BASE + path, { ...init, headers });
    const setCookie = res.headers.getSetCookie?.() ?? [];
    if (setCookie.length) this.mergeSetCookie(setCookie);
    return res;
  }

  private async login(): Promise<void> {
    const body = new URLSearchParams({
      username: this.email,
      password: this.password,
    }).toString();
    const res = await this.raw("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!res.ok) {
      throw new Error(`Login failed: ${res.status} ${await res.text()}`);
    }
    await this.saveSession();
  }

  private async authed(path: string, init: RequestInit = {}): Promise<Response> {
    let res = await this.raw(path, init);
    if (res.status === 401) {
      await this.login();
      res = await this.raw(path, init);
    }
    return res;
  }

  async get<T = Json>(path: string): Promise<T> {
    const res = await this.authed(path);
    if (!res.ok) throw new Error(`GET ${path}: ${res.status} ${await res.text()}`);
    return res.json() as Promise<T>;
  }

  async put<T = Json>(path: string): Promise<T> {
    const res = await this.authed(path, { method: "PUT" });
    if (!res.ok) throw new Error(`PUT ${path}: ${res.status} ${await res.text()}`);
    const text = await res.text();
    return (text ? JSON.parse(text) : {}) as T;
  }
}
