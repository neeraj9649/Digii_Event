"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Bell, ChevronDown, ChevronsUpDown, GraduationCap, LogOut, Menu, Moon, PanelLeftClose, Search, Sun, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { NavGroup } from "@/lib/nav";
import { Icon } from "./icons";
import { api } from "./transport";

const searchStorageKey = "schoolbridge-search";

type SearchResult = { id: string; title: string; kind: string };
export function Shell({ children, groups, org, name, demo, unread }: { children: ReactNode; groups: NavGroup[]; org: string; name: string; demo: boolean; unread: number }) {
  const path = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [menu, setMenu] = useState(false);
  const [dark, setDark] = useState(false);
  const [query, setQuery] = useState("");
  const [searchType, setSearchType] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searchError, setSearchError] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const allItems = groups.flatMap(group => group.items);
  const section = allItems.filter(item => path === item.href || (item.href !== "/" && path.startsWith(item.href + "/"))).sort((a, b) => b.href.length - a.href.length)[0]?.label
    ?? (path.startsWith("/records/") ? path.split("/")[2].replaceAll("-", " ") : "Workspace");

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const enabled = localStorage.getItem("schoolbridge-theme") === "dark";
      document.documentElement.dataset.theme = enabled ? "dark" : "light";
      setDark(enabled);
      setCollapsed(localStorage.getItem("schoolbridge-sidebar") === "collapsed");
      try { setRecent(JSON.parse(localStorage.getItem(searchStorageKey + ":" + org + ":" + name) ?? "[]") as string[]); } catch { /* Ignore invalid stored preferences. */ }
    });
    return () => cancelAnimationFrame(frame);
  }, [org, name]);

  const openSearch = useCallback(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    input.current?.focus();
  }, []);

  useEffect(() => {
    function handle(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        openSearch();
      }
    }
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [openSearch]);

  useEffect(() => {
    if (!query.trim()) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: query, ...(searchType ? { kind: searchType } : {}) });
        const rows = await api<{ data: SearchResult[] }>("/api/search?" + params, { signal: controller.signal });
        setResults(rows.data);
        setSearchError(false);
      } catch {
        if (!controller.signal.aborted) setSearchError(true);
      }
    }, 220);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query, searchType]);

  function pick(result: SearchResult) {
    const searches = [...new Set([query.trim(), ...recent])].filter(Boolean).slice(0, 6);
    setRecent(searches);
    localStorage.setItem(searchStorageKey + ":" + org + ":" + name, JSON.stringify(searches));
    dialog.current?.close();
    setQuery("");
    router.push("/records/" + result.kind + "/" + result.id);
  }

  function toggleTheme() {
    document.documentElement.dataset.theme = dark ? "light" : "dark";
    localStorage.setItem("schoolbridge-theme", dark ? "light" : "dark");
    setDark(!dark);
  }

  function toggleSidebar() {
    localStorage.setItem("schoolbridge-sidebar", collapsed ? "expanded" : "collapsed");
    setCollapsed(!collapsed);
  }

  return <div className={"shell" + (collapsed ? " collapsed" : "")}>
    <a className="skip-link" href="#main">Skip to content</a>
    {menu && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setMenu(false)} />}
    <aside className={"sidebar" + (menu ? " sidebar-open" : "")} aria-label="Main navigation">
      <div className="brand"><Link href="/" onClick={() => setMenu(false)}><GraduationCap size={30} strokeWidth={1.8} /><span>SchoolBridge</span></Link>
        <button className="icon-button collapse-button" title={collapsed ? "Expand navigation" : "Collapse navigation"} aria-label={collapsed ? "Expand navigation" : "Collapse navigation"} onClick={toggleSidebar}><PanelLeftClose size={15}/></button>
        <button className="icon-button mobile-close" title="Close navigation" onClick={() => setMenu(false)}><X size={18}/></button>
      </div>
      <div className="organisation"><span>Organisation workspace</span><div title={org}><Icon name="landmark"/><strong>{org}</strong>{demo && <small>Demo</small>}</div></div>
      <nav className="nav-scroll">{groups.map(group => <div className="nav-group" key={group.title}><p>{group.title}</p>
        {group.items.map(item => <Link key={item.href} href={item.href} title={item.label} onClick={() => setMenu(false)}
          aria-current={path === item.href || (item.href !== "/" && path.startsWith(item.href + "/")) ? "page" : undefined}>
          <Icon name={item.icon} /><span>{item.label}</span>
        </Link>)}
      </div>)}</nav>
      <div className="profile-row"><div className="avatar">{name.split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase()}</div>
        <details><summary><span>{name}</span><ChevronDown size={14}/></summary><div className="profile-menu">
          <button onClick={async () => { await api("/api/auth/logout", { method: "POST" }); router.replace("/login"); router.refresh(); }}><LogOut size={16}/> Sign out</button>
        </div></details>
        <button className="icon-button collapsed-logout" title="Sign out" aria-label="Sign out" onClick={async () => { await api("/api/auth/logout", { method: "POST" }); router.replace("/login"); router.refresh(); }}><LogOut size={18}/></button>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar"><div className="crumb"><button className="icon-button mobile-toggle" aria-label="Open navigation" onClick={() => setMenu(true)}><Menu size={21}/></button>
        <Link href="/">Workspace</Link><span>/</span><strong>{section}</strong></div>
        <div className="top-actions"><button className="search-trigger" onClick={openSearch}><Search size={18}/><span>Search schools, contacts, events...</span><kbd>⌘ K</kbd></button>
          <Link href="/notifications" className="icon-button bell" title="Notifications" aria-label={unread ? "Unread notifications" : "Notifications"}><Bell size={21}/>{unread > 0 && <i/>}</Link>
          <button className="icon-button" title="Toggle colour theme" aria-label="Toggle colour theme" onClick={toggleTheme}>{dark ? <Moon size={21}/> : <Sun size={21}/>}</button>
        </div>
      </header>
      <main className="main" id="main">{children}</main>
    </div>
    <dialog className="dialog search-dialog" ref={dialog} aria-label="Global search"><div className="dialog-head"><Search size={20}/>
      <input type="search" ref={input} aria-label="Search records" placeholder="Search records" value={query} onChange={event => setQuery(event.target.value)}/>
      <button className="icon-button" aria-label="Close search" onClick={() => dialog.current?.close()}><X size={18}/></button></div>
      <div className="search-options"><ChevronsUpDown size={15}/><select aria-label="Record type" value={searchType} onChange={event => setSearchType(event.target.value)}>
        <option value="">All record types</option>{allItems.filter(item => item.href.startsWith("/records/")).map(item => <option key={item.href} value={item.href.split("/")[2]}>{item.label}</option>)}
      </select></div>
      <div className="search-list">{query.trim() ? (searchError ? <p role="alert">Search failed. Try again.</p> :
        results.length ? results.map(row => <button key={row.id} onClick={() => pick(row)}><Icon name="file"/><span>{row.title}</span><small>{row.kind}</small></button>) : <p>No matching records.</p>)
        : recent.length ? recent.map(term => <button key={term} onClick={() => setQuery(term)}><Search size={15}/>{term}</button>) : <p>Enter a record name or city.</p>}</div>
    </dialog>
  </div>;
}
