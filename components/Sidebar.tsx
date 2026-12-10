"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import {
  Users, Search, LogOut, Moon, Sun, BellOff, Star, X, Shield, Contact,
  Pin, Archive, ArchiveRestore, MoreVertical, Phone, PhoneIncoming, PhoneOutgoing, PhoneMissed, Video,
  Settings, ChevronLeft, CheckCheck, Bell, Hash, MessageCircle, Plus, UserRound, Smile, ChevronRight,
  Inbox, UsersRound as GroupsIcon, Tag,
} from "lucide-react";
import ChannelBrowser from "./ChannelBrowser";
import { useStore } from "@/lib/store";
import { apiGet, apiPost, apiPut } from "@/lib/api";
import {
  ConversationResponse, UserResponse, PresenceEvent, MemberResponse, MessageResponse, CallResponse,
  ReminderView, TaskView,
} from "@/types";
import { subscribe, Topics } from "@/lib/socket";
import { signOut } from "@/lib/signOut";
import { playMessageChime } from "@/lib/sound";
import { desktopNotify, messageNotify } from "@/lib/notify";
import { showToast } from "@/lib/toast";
import ActivityPanel, { ActivityTab } from "./ActivityPanel";
import Avatar from "./Avatar";
import HScroll from "./HScroll";
import { LabelChip, StatusChip } from "./TicketControl";
import { labelColor } from "@/lib/labels";
import ProfileEditModal from "./ProfileEditModal";
import DirectoryModal from "./DirectoryModal";
import AdminPanel, { type AdminSection } from "./AdminPanel";
import CreateGroupModal from "./CreateGroupModal";
import SettingsModal from "./SettingsModal";
import { useTheme } from "@/hooks/useTheme";
import { useCallContext } from "@/context/CallContext";

/* ── helpers ──────────────────────────────────────────────────────────── */

function getDisplayName(conv: ConversationResponse, myUserId: number | null): string {
  if (conv.type === "GROUP") return conv.name ?? "Group Chat";
  const other = conv.members.find((m: MemberResponse) => m.id !== myUserId);
  return other?.name ?? "Unknown";
}

function getOtherMember(conv: ConversationResponse, myUserId: number | null): MemberResponse | undefined {
  if (conv.type === "GROUP") return undefined;
  return conv.members.find((m: MemberResponse) => m.id !== myUserId);
}

function relativeTime(iso?: string): string {
  if (!iso) return "";
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function callDuration(call: CallResponse): string {
  if (!call.answeredAt || !call.endedAt) return "";
  const secs = Math.max(0, Math.round((new Date(call.endedAt).getTime() - new Date(call.answeredAt).getTime()) / 1000));
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return m > 0 ? `${m}:${String(s).padStart(2, "0")}` : `${s}s`;
}

function isMutedConv(conv: ConversationResponse): boolean {
  return !!conv.mutedUntil && new Date(conv.mutedUntil).getTime() > Date.now();
}

const STATUS_PRESETS = [
  { emoji: "🟢", text: "Available" },
  { emoji: "🗓️", text: "In a Meeting" },
  { emoji: "🥪", text: "Out for Lunch" },
  { emoji: "🔕", text: "Focus Mode / DND" },
  { emoji: "✈️", text: "Out of Office / Leave" },
];

/* ── component ────────────────────────────────────────────────────────── */

export default function Sidebar() {
  const { theme, setTheme, toggleTheme } = useTheme();
  const { initiateCall } = useCallContext();
  const drafts             = useStore((s) => s.drafts);
  const upsertConversation = useStore((s) => s.upsertConversation);
  const [showArchived, setShowArchived] = useState(false);
  const [menuConvId, setMenuConvId]     = useState<number | null>(null);
  const [calls, setCalls]               = useState<CallResponse[] | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [activityTab, setActivityTab]   = useState<ActivityTab | null>(null);
  const [isChannelsOpen, setIsChannelsOpen] = useState(false);
  const [activityCount, setActivityCount] = useState(0);
  const activityUserId = useStore((s) => s.userId);

  /* ── activity badge: unseen mentions + due reminders + open tasks assigned by others ── */
  const refreshActivity = useCallback(async () => {
    const userId = activityUserId;
    if (!userId) return;
    try {
      const [mentions, reminders, tasks] = await Promise.all([
        apiGet<MessageResponse[]>("/api/messages/mentions", { limit: 50 }),
        apiGet<ReminderView[]>("/api/reminders"),
        apiGet<TaskView[]>("/api/tasks", { scope: "assigned" }),
      ]);
      let seen = 0;
      try { seen = new Date(localStorage.getItem(`office_mentions_seen_${userId}`) ?? 0).getTime() || 0; } catch {}
      const unseenMentions = mentions.filter((m) => new Date(m.createdAt).getTime() > seen).length;
      const dueReminders = reminders.filter((r) => r.status === "FIRED").length;
      const openFromOthers = tasks.filter((t) => t.status === "OPEN" && t.createdBy !== userId).length;
      setActivityCount(unseenMentions + dueReminders + openFromOthers);
    } catch {}
  }, [activityUserId]);

  useEffect(() => {
    // Initial badge count; a fetch callback, not a synchronous setState.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refreshActivity();
  }, [refreshActivity]);

  /* ── live reminders & task assignments (private queues) ───────────── */
  useEffect(() => {
    if (!activityUserId) return;
    let subR: { unsubscribe: () => void } | null = null;
    let subT: { unsubscribe: () => void } | null = null;
    (async () => {
      try {
        subR = await subscribe("/user/queue/reminders", (frame) => {
          const r: ReminderView = JSON.parse(frame.body);
          const text = r.note || (r.messageSnippet ? `${r.messageSender}: ${r.messageSnippet}` : "Reminder");
          showToast(`⏰ Reminder: ${text}`);
          playMessageChime();
          desktopNotify("⏰ Reminder", text, {
            tag: `reminder-${r.id}`,
            onClick: () => r.conversationId && useStore.getState().openChatAt(r.conversationId, r.messageId),
          });
          refreshActivity();
        });
        subT = await subscribe("/user/queue/tasks", (frame) => {
          const t: TaskView = JSON.parse(frame.body);
          showToast(`📋 ${t.createdByName} assigned you a task: ${t.title}`);
          desktopNotify(`New task from ${t.createdByName}`, t.title, { tag: `task-${t.id}` });
          refreshActivity();
        });
      } catch (err) {
        console.error("Activity subscription error:", err);
      }
    })();
    return () => { subR?.unsubscribe(); subT?.unsubscribe(); };
  }, [activityUserId, refreshActivity]);

  const userId    = useStore((s) => s.userId);
  const userName  = useStore((s) => s.userName);
  const userRole  = useStore((s) => s.userRole);

  const conversations       = useStore((s) => s.conversations);
  const setConversations     = useStore((s) => s.setConversations);
  const activeConversationId = useStore((s) => s.activeConversationId);
  const setActiveConversation = useStore((s) => s.setActiveConversation);

  const users    = useStore((s) => s.users);
  const setUsers = useStore((s) => s.setUsers);

  const onlineUserIds = useStore((s) => s.onlineUserIds);
  const initOnline    = useStore((s) => s.initOnline);
  const setOnline     = useStore((s) => s.setOnline);
  const setOffline    = useStore((s) => s.setOffline);

  const userStatus          = useStore((s) => s.userStatus);
  const setUserStatus       = useStore((s) => s.setUserStatus);
  const setStatusForUser    = useStore((s) => s.setStatusForUser);
  const setGlobalSearchOpen = useStore((s) => s.setGlobalSearchOpen);
  const starredMessages     = useStore((s) => s.starredMessages);
  const loadStarred         = useStore((s) => s.loadStarred);
  const setLastSeen         = useStore((s) => s.setLastSeen);
  const statusesByUserId    = useStore((s) => s.statusesByUserId);

  const [tab, setTab]                     = useState<"chats" | "directory" | "starred" | "calls">("chats");
  const [search, setSearch]               = useState("");
  const [isGroupOpen, setIsGroupOpen]     = useState(false);
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showDirectory, setShowDirectory] = useState(false);
  const [isAdminOpen, setIsAdminOpen]         = useState(false);
  const [adminSection, setAdminSection]       = useState<AdminSection>("users");
  const [openReports, setOpenReports]         = useState(0);

  const openAdmin = useCallback((section: AdminSection) => {
    setAdminSection(section);
    setIsAdminOpen(true);
  }, []);

  /* ── chat labels & status: someone in a chat changed them ─────────── */
  const [ticketFilter, setTicketFilter] = useState<string>("all"); // "all" | "OPEN" | "DONE" | "label:<name>"
  const [kindFilter, setKindFilter] = useState<"all" | "unread" | "groups">("all");
  useEffect(() => {
    if (!userId || userRole === "PROVIDER") return;
    let sub: { unsubscribe: () => void } | null = null;
    (async () => {
      try {
        sub = await subscribe("/user/queue/conversation-ticket", (frame) => {
          const ev = JSON.parse(frame.body) as Pick<ConversationResponse, "labels" | "ticketStatus" | "ticketUpdatedByName" | "ticketUpdatedAt">
            & { conversationId: number };
          const s = useStore.getState();
          const conv = s.conversations.find((c) => c.id === ev.conversationId);
          if (conv) {
            s.upsertConversation({ ...conv, labels: ev.labels ?? [], ticketStatus: ev.ticketStatus ?? null,
              ticketUpdatedByName: ev.ticketUpdatedByName, ticketUpdatedAt: ev.ticketUpdatedAt });
          }
        });
      } catch (err) {
        console.error("Label subscription error:", err);
      }
    })();
    return () => { sub?.unsubscribe(); };
  }, [userId, userRole]);

  /* ── reports: admins get new-report alerts + badge; reporters hear back when it's reviewed ── */
  useEffect(() => {
    if (!userId) return;
    if (userRole === "ADMIN") {
      apiGet<{ open: number }>("/api/admin/reports/count").then((r) => setOpenReports(r.open)).catch(() => {});
      // Link from the new-report email: /?open=reports
      const params = new URLSearchParams(window.location.search);
      if (params.get("open") === "reports") {
        // One-time deep link read from the URL (only known in the browser), then removed.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        openAdmin("reports");
        params.delete("open");
        const qs = params.toString();
        window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : ""));
      }
    }
    let sub: { unsubscribe: () => void } | null = null;
    (async () => {
      try {
        sub = await subscribe("/user/queue/reports", (frame) => {
          const ev = JSON.parse(frame.body) as {
            type: "NEW" | "COUNT" | "REVIEWED"; reportId: number; openCount?: number;
            reporterName?: string; targetName?: string; reason?: string; status?: string; note?: string | null;
          };
          if (typeof ev.openCount === "number") setOpenReports(ev.openCount);
          if (ev.type === "NEW") {
            showToast(`🚩 New report: ${ev.reporterName} reported ${ev.targetName} (${ev.reason})`);
            desktopNotify("🚩 New report", `${ev.reporterName} reported ${ev.targetName} (${ev.reason})`, {
              tag: `report-${ev.reportId}`,
              onClick: () => openAdmin("reports"),
            });
          } else if (ev.type === "REVIEWED") {
            const outcome = ev.status === "RESOLVED" ? "reviewed and action was taken" : "reviewed and closed";
            const text = `Your report about ${ev.targetName} was ${outcome}.${ev.note ? ` Admin's note: ${ev.note}` : ""}`;
            showToast(`✅ ${text}`);
            desktopNotify("✅ Report reviewed", text, { tag: `report-${ev.reportId}` });
          }
        });
      } catch (err) {
        console.error("Report subscription error:", err);
      }
    })();
    return () => { sub?.unsubscribe(); };
  }, [userId, userRole, openAdmin]);

  /* ── initial data ────────────────────────────────────────────────── */
  useEffect(() => {
    apiGet<ConversationResponse[]>("/api/conversations")
      .then((convs) => {
        setConversations(convs);
      })
      .catch(console.error);

    apiGet<UserResponse[]>("/api/users")
      .then(setUsers)
      .catch(console.error);

    apiGet<number[]>("/api/presence/online")
      .then((ids) => { if (Array.isArray(ids)) initOnline(ids); })
      .catch(console.error);

    loadStarred();
  }, [setConversations, setUsers, initOnline, setActiveConversation, loadStarred]);

  /* ── presence websocket ──────────────────────────────────────────── */
  useEffect(() => {
    let sub: { unsubscribe: () => void } | null = null;
    (async () => {
      try {
        sub = await subscribe(Topics.presence(), (frame) => {
          const ev: PresenceEvent = JSON.parse(frame.body);
          if (ev.status === "ONLINE") setOnline(ev.userId);
          else {
            setOffline(ev.userId);
            setLastSeen(ev.userId, ev.lastSeenAt ?? new Date().toISOString());
          }
        });
      } catch (err) {
        console.error("Presence subscription error:", err);
      }
    })();
    return () => { sub?.unsubscribe(); };
  }, [setOnline, setOffline, setLastSeen]);

  /* ── new messages in ANY of my chats (private queue) ─────────────── */
  useEffect(() => {
    if (!userId) return;
    let sub: { unsubscribe: () => void } | null = null;
    (async () => {
      try {
        sub = await subscribe("/user/queue/messages", (frame) => {
          const msg: MessageResponse = JSON.parse(frame.body);
          const state = useStore.getState();
          // The open chat handles its own messages via the conversation topic.
          if (msg.conversationId === state.activeConversationId) return;

          const conv = state.conversations.find((c) => c.id === msg.conversationId);
          if (!conv) {
            // New chat, or one I had deleted that a message brought back.
            apiGet<ConversationResponse>(`/api/conversations/${msg.conversationId}`)
              .then((c) => state.upsertConversation(c))
              .catch(() => {});
          } else {
            state.addMessage(msg);
            if (msg.senderId !== userId) state.incrementUnread(msg.conversationId);
          }

          if (msg.senderId === userId) return;
          const me = (useStore.getState().userName ?? "").toLowerCase();
          const text = (msg.content ?? "").toLowerCase();
          const mentionsMe = (me && (text.includes(`@${me}`) || text.startsWith(`replying to ${me}:`)))
            || (conv?.type === "GROUP" && /(^|[^\w@])@(all|here|channel)\b/.test(text));
          if (mentionsMe) setActivityCount((n) => n + 1);
          // Mentions still alert in muted chats (like WhatsApp); plain messages don't.
          if (conv && isMutedConv(conv) && !mentionsMe) return;
          playMessageChime();
          messageNotify(
            conv?.type === "GROUP" ? `${msg.senderName} · ${conv.name ?? "Group"}` : msg.senderName,
            msg.content || "Sent an attachment",
            { conversationId: msg.conversationId, messageId: msg.id },
            { toastInApp: true } // it's a different chat from the one on screen
          );
        });
      } catch (err) {
        console.error("Message queue subscription error:", err);
      }
    })();
    return () => { sub?.unsubscribe(); };
  }, [userId]);

  /* ── profile updates (photo, job title, manager) ── */
  useEffect(() => {
    let sub: { unsubscribe: () => void } | null = null;
    subscribe("/topic/user.updated", (frame) => useStore.getState().upsertUser(JSON.parse(frame.body)))
      .then((s) => { sub = s; })
      .catch(() => {});
    return () => sub?.unsubscribe();
  }, []);

  /* ── user status websocket ────────────────────────────────────────── */
  useEffect(() => {
    let sub: { unsubscribe: () => void } | null = null;
    (async () => {
      try {
        sub = await subscribe(Topics.userStatus(), (frame) => {
          const ev = JSON.parse(frame.body) as { userId: number; status: string };
          if (ev.userId === userId) return; // skip own status updates
          if (ev.status && ev.status.trim()) {
            // Parse "emoji text" format
            const trimmed = ev.status.trim();
            const match = trimmed.match(/^([\uD800-\uDBFF][\uDC00-\uDFFF]|\p{Extended_Pictographic}|[\u2600-\u27BF])\s*(.*)$/u);
            if (match) {
              setStatusForUser(ev.userId, { emoji: match[1], text: match[2] || "Busy" });
            } else {
              setStatusForUser(ev.userId, { emoji: "💼", text: trimmed });
            }
          } else {
            setStatusForUser(ev.userId, null);
          }
        });
      } catch (err) {
        console.error("User status subscription error:", err);
      }
    })();
    return () => { sub?.unsubscribe(); };
  }, [userId, setStatusForUser]);

  /* ── derived data ────────────────────────────────────────────────── */
  const { sortedConvs, archivedCount, archivedUnread, ticketCounts, labelsInUse, unreadChats } = useMemo(() => {
    const q = search.toLowerCase();
    const matchesTicket = (c: ConversationResponse) =>
      ticketFilter === "all" ? true
        : ticketFilter.startsWith("label:")
          ? (c.labels ?? []).some((l) => l.toLowerCase() === ticketFilter.slice(6).toLowerCase())
          : c.ticketStatus === ticketFilter;
    const matchesKind = (c: ConversationResponse) =>
      kindFilter === "unread" ? c.unreadCount > 0 || c.id === activeConversationId // keep the open chat in view
        : kindFilter === "groups" ? c.type === "GROUP"
        : true;
    const matches = conversations.filter((c) => {
      if (!matchesKind(c)) return false;
      const name = getDisplayName(c, userId);
      // Typing a label's name also finds chats with that label.
      return (name.toLowerCase().includes(q) || (!!q && (c.labels ?? []).some((l) => l.toLowerCase().includes(q))))
        && matchesTicket(c);
    });
    const labelSet = new Map<string, string>();
    conversations.forEach((c) => (c.labels ?? []).forEach((l) => { if (!labelSet.has(l.toLowerCase())) labelSet.set(l.toLowerCase(), l); }));
    const archived = conversations.filter((c) => c.archived);
    const list = matches
      .filter((c) => (showArchived ? c.archived : !c.archived))
      .sort((a, b) => {
        if (!showArchived && !!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
        const tA = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
        const tB = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
        return tB - tA;
      });
    return {
      sortedConvs: list,
      archivedCount: archived.length,
      archivedUnread: archived.filter((c) => c.unreadCount > 0).length,
      ticketCounts: {
        OPEN: conversations.filter((c) => c.ticketStatus === "OPEN").length,
        DONE: conversations.filter((c) => c.ticketStatus === "DONE").length,
      },
      labelsInUse: [...labelSet.values()].sort((a, b) => a.localeCompare(b)),
      unreadChats: conversations.filter((c) => !c.archived && c.unreadCount > 0).length,
    };
  }, [conversations, search, userId, showArchived, ticketFilter, kindFilter, activeConversationId]);

  /* ── keyboard: Alt+↑/↓ switches chats, Ctrl+/ shows shortcuts ───── */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "/") {
        e.preventDefault();
        setIsSettingsOpen(true);
        return;
      }
      if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
      if (sortedConvs.length === 0) return;
      e.preventDefault();
      const idx = sortedConvs.findIndex((c) => c.id === activeConversationId);
      const next =
        idx === -1 ? 0 : e.key === "ArrowDown" ? Math.min(idx + 1, sortedConvs.length - 1) : Math.max(idx - 1, 0);
      setActiveConversation(sortedConvs[next].id);
      setTab("chats");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sortedConvs, activeConversationId, setActiveConversation]);

  /* ── call log (loaded when the Calls tab opens) ──────────────────── */
  const openCallsTab = () => {
    setTab("calls");
    apiGet<CallResponse[]>("/api/calls/history")
      .then(setCalls)
      .catch((err) => {
        console.error("Failed to load call history:", err);
        setCalls([]);
      });
  };

  /* ── chat row actions ─────────────────────────────────────────────── */
  const handlePinToggle = async (conv: ConversationResponse) => {
    setMenuConvId(null);
    try {
      upsertConversation(await apiPut<ConversationResponse>(`/api/conversations/${conv.id}/pin`, { pinned: !conv.pinned }));
    } catch (err) {
      console.error("Failed to pin chat:", err);
      alert("Couldn't pin this chat. You can pin up to 5 chats.");
    }
  };

  const handleArchiveToggle = async (conv: ConversationResponse) => {
    setMenuConvId(null);
    try {
      upsertConversation(await apiPut<ConversationResponse>(`/api/conversations/${conv.id}/archive`, { archived: !conv.archived }));
      if (conv.id === activeConversationId && !conv.archived) setActiveConversation(null);
    } catch (err) {
      console.error("Failed to archive chat:", err);
    }
  };

  const handleMarkRead = async (conv: ConversationResponse) => {
    setMenuConvId(null);
    useStore.getState().clearUnread(conv.id);
    apiPost(`/api/conversations/${conv.id}/read`).catch(() => {});
  };

  const filteredUsers = useMemo(() =>
    users.filter(
      (u) =>
        u.id !== userId &&
        (u.name.toLowerCase().includes(search.toLowerCase()) ||
         u.email.toLowerCase().includes(search.toLowerCase()) ||
         (u.department && u.department.toLowerCase().includes(search.toLowerCase())))
    ),
    [users, search, userId]
  );

  const starredList = useMemo(
    () =>
      starredMessages.map((msg) => {
        const conv = conversations.find((c) => c.id === msg.conversationId);
        const convName = conv
          ? conv.type === "GROUP"
            ? conv.name ?? "Group"
            : conv.members.find((m) => m.id !== userId)?.name ?? "Direct"
          : "Chat";
        return { convId: msg.conversationId, convName, msg };
      }),
    [starredMessages, conversations, userId]
  );

  /* ── actions ─────────────────────────────────────────────────────── */
  const handleSelectStatus = async (preset: { emoji: string; text: string } | null) => {
    setUserStatus(preset);
    setShowStatusModal(false);
    try {
      const raw = preset ? preset.emoji + " " + preset.text : "";
      await apiPut("/api/users/status", { status: raw });
      // Refresh users to get updated work status for all members
      apiGet<UserResponse[]>("/api/users").then(setUsers).catch(console.error);
    } catch (err) {
      console.error("Failed to update work status:", err);
    }
  };

  const handleLogout = signOut;

  const handleStartDirect = async (otherUserId: number) => {
    try {
      const conv = await apiPost<ConversationResponse>("/api/conversations/direct", { otherUserId });
      setConversations(
        conversations.some((c) => c.id === conv.id) ? conversations : [conv, ...conversations]
      );
      setActiveConversation(conv.id);
      setTab("chats");
    } catch (err) {
      console.error("Failed to start direct chat:", err);
    }
  };

  const handleGroupCreated = (conv: ConversationResponse) => {
    setConversations([conv, ...conversations]);
    setActiveConversation(conv.id);
    setTab("chats");
  };

  /* ── layout: navigation, "me" menu, people online ───────────────── */
  const [meMenuOpen, setMeMenuOpen] = useState(false);
  const totalUnread = conversations.reduce((n, c) => n + (c.archived ? 0 : c.unreadCount || 0), 0);
  const onlinePeople = useMemo(
    () => users.filter((u) => u.id !== userId && onlineUserIds.has(u.id)).slice(0, 24),
    [users, userId, onlineUserIds],
  );
  const NAV = [
    { key: "chats", label: "Messages", Icon: MessageCircle, badge: totalUnread },
    { key: "calls", label: "Calls", Icon: Phone, badge: 0 },
    { key: "directory", label: "Contacts", Icon: UserRound, badge: 0 },
    { key: "starred", label: "Starred", Icon: Star, badge: 0 },
  ] as const;
  const goTo = (key: (typeof NAV)[number]["key"]) => {
    if (key === "calls") return openCallsTab();
    if (key === "chats") { setKindFilter("all"); setTicketFilter("all"); }
    setTab(key);
  };
  /** Rail shortcuts: jump to the chat list with one filter on (click again to turn it off). */
  const railFilter = (kind: "unread" | "groups" | null, ticket = "all") => {
    setTab("chats");
    setShowArchived(false);
    const same = kindFilter === (kind ?? "all") && ticketFilter === ticket;
    setKindFilter(same ? "all" : kind ?? "all");
    setTicketFilter(same ? "all" : ticket);
  };
  const filtered = tab === "chats" && (kindFilter !== "all" || ticketFilter !== "all");
  const title = tab === "chats" && filtered
    ? kindFilter === "unread" ? "Unread" : kindFilter === "groups" ? "Groups"
      : ticketFilter.startsWith("label:") ? ticketFilter.slice(6) : ticketFilter === "OPEN" ? "Open" : ticketFilter === "DONE" ? "Done" : "Messages"
    : NAV.find((n) => n.key === tab)?.label ?? "Messages";
  const closeMe = (then?: () => void) => { setMeMenuOpen(false); then?.(); };
  const statusLine = userStatus ? `${userStatus.emoji} ${userStatus.text}` : "Available";

  /* ── render ──────────────────────────────────────────────────────── */
  return (
    <aside className="sb">
      {/* Desktop: slim brand rail on the left (on phones it becomes the bottom tab bar) */}
      <nav className="sb-rail" aria-label="Main">
        {/* eslint-disable-next-line @next/next/no-img-element -- tiny static logo */}
        <img src="/jcat-icon-192.png" alt="JCAT Connect" className="sb-rail-logo" width={40} height={40} />
        <div className="sb-rail-nav">
          {NAV.map(({ key, label, Icon, badge }) => (
            <button
              key={key}
              type="button"
              className={`sb-rail-btn ${tab === key && !(key === "chats" && filtered) ? "sb-rail-btn--on" : ""}`}
              onClick={() => goTo(key)}
              title={label}
              aria-label={label}
              aria-current={tab === key ? "page" : undefined}
            >
              <Icon size={21} strokeWidth={tab === key ? 2.2 : 1.8} />
              <span className="sb-rail-label">{label}</span>
              {badge > 0 && <span className="sb-rail-badge">{badge > 99 ? "99+" : badge}</span>}
            </button>
          ))}
          <span className="sb-rail-sep" aria-hidden="true" />
          <button type="button" className={`sb-rail-btn sb-rail-btn--filter ${tab === "chats" && kindFilter === "unread" ? "sb-rail-btn--on" : ""}`}
            onClick={() => railFilter("unread")} title="Unread chats" aria-label={`Unread chats${unreadChats ? ` (${unreadChats})` : ""}`}
            aria-pressed={tab === "chats" && kindFilter === "unread"}>
            <Inbox size={19} strokeWidth={1.8} />
            <span className="sb-rail-label">Unread</span>
            {unreadChats > 0 && <span className="sb-rail-badge sb-rail-badge--soft">{unreadChats > 99 ? "99+" : unreadChats}</span>}
          </button>
          <button type="button" className={`sb-rail-btn sb-rail-btn--filter ${tab === "chats" && kindFilter === "groups" ? "sb-rail-btn--on" : ""}`}
            onClick={() => railFilter("groups")} title="Group chats" aria-label="Group chats" aria-pressed={tab === "chats" && kindFilter === "groups"}>
            <GroupsIcon size={19} strokeWidth={1.8} />
            <span className="sb-rail-label">Groups</span>
          </button>
          {labelsInUse.slice(0, 3).map((l) => {
            const on = tab === "chats" && ticketFilter === `label:${l}` && kindFilter === "all";
            return (
              <button key={l} type="button" className={`sb-rail-btn sb-rail-btn--filter ${on ? "sb-rail-btn--on" : ""}`}
                onClick={() => railFilter(null, `label:${l}`)} title={`Chats labelled ${l}`} aria-label={`Chats labelled ${l}`} aria-pressed={on}>
                <Tag size={19} strokeWidth={1.8} style={{ color: on ? undefined : labelColor(l) }} />
                <span className="sb-rail-label">{l}</span>
              </button>
            );
          })}
        </div>
        <div className="sb-rail-bottom">
          <button
            type="button"
            className="sb-rail-btn sb-rail-btn--sm"
            onClick={() => setActivityTab("mentions")}
            title="Activity: mentions, tasks, reminders, scheduled"
            aria-label={`Activity${activityCount > 0 ? ` (${activityCount} new)` : ""}`}
          >
            <Bell size={19} strokeWidth={1.8} />
            {activityCount > 0 && <span className="sb-rail-badge">{activityCount > 99 ? "99+" : activityCount}</span>}
          </button>
          <button type="button" className="sb-rail-btn sb-rail-btn--sm" onClick={() => setIsSettingsOpen(true)} title="Settings (Ctrl + /)" aria-label="Settings">
            <Settings size={19} strokeWidth={1.8} />
          </button>
          <button type="button" className="sb-rail-me" onClick={() => setMeMenuOpen((v) => !v)} title="You: profile, status, theme, log out" aria-label="Your account" aria-expanded={meMenuOpen}>
            <Avatar userId={userId} name={userName ?? "User"} size={40} />
            <span className="sb-rail-me-status" aria-hidden="true">{userStatus ? userStatus.emoji : ""}</span>
          </button>
        </div>
      </nav>

      <div className="sb-panel">
        <header className="sb-head">
          <div className="sb-head-row">
            <button type="button" className="sb-circle-btn sb-phone-only" onClick={() => setGlobalSearchOpen(true)} aria-label="Search messages, files and people">
              <Search size={19} />
            </button>
            <h1 className="sb-title">{title}</h1>
            <div className="sb-head-actions">
              {userRole !== "PROVIDER" && tab === "chats" && (
                <button type="button" className="sb-circle-btn sb-desktop-only" onClick={() => setIsChannelsOpen(true)} title="Browse public channels" aria-label="Browse public channels">
                  <Hash size={18} />
                </button>
              )}
              {userRole !== "PROVIDER" && (
                <button type="button" className="sb-circle-btn sb-circle-btn--accent sb-desktop-only" onClick={() => setIsGroupOpen(true)} title="New group" aria-label="New group">
                  <Plus size={19} />
                </button>
              )}
              <button
                type="button"
                className="sb-circle-btn sb-phone-only"
                onClick={() => setActivityTab("mentions")}
                aria-label={`Activity${activityCount > 0 ? ` (${activityCount} new)` : ""}`}
              >
                <Bell size={18} />
                {activityCount > 0 && <span className="sb-rail-badge">{activityCount > 99 ? "99+" : activityCount}</span>}
              </button>
              <button type="button" className="sb-head-me sb-phone-only" onClick={() => setMeMenuOpen((v) => !v)} aria-label="Your account" aria-expanded={meMenuOpen}>
                <Avatar userId={userId} name={userName ?? "User"} size={40} />
              </button>
            </div>
          </div>

          {/* People online now (and your own status first), like stories */}
          {tab === "chats" && (
            <HScroll className="sb-people" label="Online now">
              <button type="button" role="listitem" className="sb-person" onClick={() => setShowStatusModal(true)} title="Set your status">
                <span className="sb-person-ring sb-person-ring--me">
                  <Avatar userId={userId} name={userName ?? "You"} size={50} />
                  <span className="sb-person-add">{userStatus ? userStatus.emoji : <Plus size={11} strokeWidth={3} />}</span>
                </span>
                <span className="sb-person-name">My status</span>
              </button>
              {onlinePeople.map((u) => (
                <button key={u.id} type="button" role="listitem" className="sb-person" onClick={() => handleStartDirect(u.id)} title={`Message ${u.name}`}>
                  <span className="sb-person-ring">
                    <Avatar userId={u.id} name={u.name} size={50} online />
                  </span>
                  <span className="sb-person-name">{u.name.split(" ")[0]}</span>
                </button>
              ))}
              {onlinePeople.length === 0 && <span className="sb-people-empty">No one else is online right now</span>}
            </HScroll>
          )}
        </header>

        <div className="sb-sheet">
          <span className="sb-sheet-handle" aria-hidden="true" />
          {/* search */}
          <div className="sb-search">
            <Search size={16} className="sb-search-icon" />
            <input
              type="text"
              placeholder={tab === "directory" ? "Search people…" : tab === "calls" ? "Search calls…" : "Search chats…"}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Filter conversations"
            />
            {/* Search everything (messages, files, people) */}
            <button
              type="button"
              className="sb-search-all"
              onClick={() => setGlobalSearchOpen(true)}
              title="Search all messages, files and people (Ctrl+K)"
              aria-label="Search everything"
            >
              Ctrl K
            </button>
          </div>

      {/* list */}
      <div className="sb-list" key={tab}>
        {tab === "chats" ? (
          <>
          {/* Labels & status filter: only once some chat uses them */}
          {!showArchived && (
            <div className="sb-tfilter" role="toolbar" aria-label="Filter chats">
              {[
                ["all", "All"],
                ["kind:unread", `Unread${unreadChats ? ` ${unreadChats}` : ""}`],
                ["kind:groups", "Groups"],
                ...(userRole !== "PROVIDER" && (ticketCounts.OPEN + ticketCounts.DONE > 0 || ticketFilter === "OPEN" || ticketFilter === "DONE")
                  ? [["OPEN", `Open${ticketCounts.OPEN ? ` ${ticketCounts.OPEN}` : ""}`], ["DONE", "Done"]] : []),
                ...(userRole !== "PROVIDER" ? labelsInUse.map((l) => [`label:${l}`, l]) : []),
              ].map(([key, text]) => {
                const on = key === "all" ? !filtered
                  : key.startsWith("kind:") ? kindFilter === key.slice(5)
                  : ticketFilter === key;
                return (
                <button
                  key={key}
                  type="button"
                  className={`sb-tfilter-btn ${on ? "sb-tfilter-btn--on" : ""}`}
                  aria-pressed={on}
                  onClick={() => {
                    if (key === "all") { setKindFilter("all"); setTicketFilter("all"); }
                    else if (key.startsWith("kind:")) setKindFilter(on ? "all" : key.slice(5) as "unread" | "groups");
                    else setTicketFilter(on ? "all" : key);
                  }}
                >
                  {key.startsWith("label:") && <span className="sb-tfilter-dot" style={{ background: labelColor(text) }} />}
                  {text}
                </button>
                );
              })}
            </div>
          )}
          {showArchived ? (
            <button type="button" className="sb-archived-row" onClick={() => setShowArchived(false)}>
              <ChevronLeft size={16} /> <span>Archived chats</span>
            </button>
          ) : archivedCount > 0 && (
            <button type="button" className="sb-archived-row" onClick={() => setShowArchived(true)}>
              <Archive size={16} /> <span>Archived</span>
              <span className="sb-archived-count">{archivedUnread > 0 ? `${archivedUnread} unread` : archivedCount}</span>
            </button>
          )}
          {sortedConvs.length === 0 ? (
            <p className="sb-empty">{kindFilter === "unread" ? "You're all caught up" : filtered ? "No chats match this filter" : showArchived ? "No archived chats" : "No conversations yet"}</p>
          ) : (
            sortedConvs.map((conv) => {
              const name = getDisplayName(conv, userId);
              const other = getOtherMember(conv, userId);
              const isOnline = other ? onlineUserIds.has(other.id) : false;
              const isActive = conv.id === activeConversationId;
              const isMuted = isMutedConv(conv);
              const draft = !isActive ? drafts[conv.id] : undefined;

              return (
                <div
                  key={conv.id}
                  className="sb-item-row"
                  onContextMenu={(e) => { e.preventDefault(); setMenuConvId(conv.id); }}
                >
                <button
                  className={`sb-item ${isActive ? "sb-item--active" : ""}`}
                  onClick={() => setActiveConversation(conv.id)}
                >
                  <div className="sb-item-avatar">
                    {conv.type === "GROUP" ? (
                      <div className="sb-group-icon">
                        <Users size={21} />
                      </div>
                    ) : (
                      <Avatar userId={other?.id} name={name} size={48} online={isOnline} />
                    )}
                  </div>
                  <div className="sb-item-body">
                    <div className="sb-item-top">
                      <div style={{ display: "flex", alignItems: "center", gap: "6px", overflow: "hidden", minWidth: 0 }}>
  <span className="sb-item-name">{name}</span>
  {other && statusesByUserId[other.id] && (
    <span className="sb-item-status-pill" title={other ? name + ": " + statusesByUserId[other.id].text : ""}>
      {statusesByUserId[other.id].emoji}
    </span>
  )}
</div>
                      <span className="sb-item-time">{relativeTime(conv.lastMessageAt)}</span>
                    </div>
                    <div className="sb-item-bottom">
                      <span className="sb-item-preview">
                        {draft ? (
                          <><span className="sb-draft-label">Draft:</span> {draft}</>
                        ) : (
                          conv.lastMessagePreview || "No messages yet"
                        )}
                      </span>
                      <div className="sb-item-indicators">
                        {conv.pinned && !showArchived && <Pin size={12} className="sb-muted-icon" />}
                        {isMuted && <BellOff size={13} className="sb-muted-icon" />}
                        {conv.unreadCount > 0 && (
                          <span className={`sb-badge ${isMuted ? "sb-badge--muted" : ""}`}>
                            {conv.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                    {(conv.ticketStatus || (conv.labels?.length ?? 0) > 0) && (
                      <div className="sb-item-tags">
                        {conv.ticketStatus && <StatusChip status={conv.ticketStatus} />}
                        {(conv.labels ?? []).slice(0, 2).map((l) => <LabelChip key={l} label={l} />)}
                        {(conv.labels?.length ?? 0) > 2 && <span className="sb-item-tags-more">+{conv.labels!.length - 2}</span>}
                      </div>
                    )}
                  </div>
                </button>
                <button
                  type="button"
                  className={`sb-item-menu-btn ${menuConvId === conv.id ? "sb-item-menu-btn--open" : ""}`}
                  aria-label={`Options for ${name}`}
                  onClick={() => setMenuConvId(menuConvId === conv.id ? null : conv.id)}
                >
                  <MoreVertical size={15} />
                </button>
                {menuConvId === conv.id && (
                  <>
                    <div className="sb-menu-backdrop" onClick={() => setMenuConvId(null)} />
                    <div className="sb-item-menu" role="menu">
                      {!conv.archived && (
                        <button type="button" role="menuitem" onClick={() => handlePinToggle(conv)}>
                          <Pin size={14} /> {conv.pinned ? "Unpin chat" : "Pin chat"}
                        </button>
                      )}
                      <button type="button" role="menuitem" onClick={() => handleArchiveToggle(conv)}>
                        {conv.archived ? <><ArchiveRestore size={14} /> Unarchive chat</> : <><Archive size={14} /> Archive chat</>}
                      </button>
                      {conv.unreadCount > 0 && (
                        <button type="button" role="menuitem" onClick={() => handleMarkRead(conv)}>
                          <CheckCheck size={14} /> Mark as read
                        </button>
                      )}
                    </div>
                  </>
                )}
                </div>
              );
            })
          )}
          </>
        ) : tab === "calls" ? (
          calls === null ? (
            <p className="sb-empty">Loading calls…</p>
          ) : calls.length === 0 ? (
            <div className="sb-empty">
              <Phone size={32} style={{ opacity: 0.4, margin: "0 auto 0.5rem" }} />
              <p>No calls yet</p>
            </div>
          ) : (
            calls.map((call) => {
              const conv = conversations.find((c) => c.id === call.conversationId);
              const name = conv ? getDisplayName(conv, userId) : call.initiatorName;
              const other = conv ? getOtherMember(conv, userId) : undefined;
              const outgoing = call.initiatorId === userId;
              const missed = call.status === "MISSED" || call.status === "REJECTED";
              const DirIcon = missed && !outgoing ? PhoneMissed : outgoing ? PhoneOutgoing : PhoneIncoming;
              const duration = callDuration(call);
              return (
                <div key={call.id} className="sb-item sb-call-item">
                  {conv?.type === "GROUP" ? (
                    <div className="sb-group-icon"><Users size={21} /></div>
                  ) : (
                    <Avatar userId={other?.id} name={name} size={48} online={other ? onlineUserIds.has(other.id) : false} />
                  )}
                  <div className="sb-item-body">
                    <div className="sb-item-top">
                      <span className={`sb-item-name ${missed && !outgoing ? "sb-call-missed" : ""}`}>{name}</span>
                      <span className="sb-item-time">{relativeTime(call.startedAt)}</span>
                    </div>
                    <div className="sb-item-bottom">
                      <span className={`sb-item-preview sb-call-meta ${missed && !outgoing ? "sb-call-missed" : ""}`}>
                        <DirIcon size={13} />
                        {missed ? (outgoing ? "No answer" : "Missed") : outgoing ? "Outgoing" : "Incoming"}
                        {call.type === "VIDEO" ? " video" : " voice"} call{duration && ` · ${duration}`}
                      </span>
                      {other && !conv?.blockedByMe && !conv?.blockedMe && (
                        <div className="sb-item-indicators">
                          <button
                            type="button"
                            className="sb-call-btn"
                            title={`Call ${name} back`}
                            onClick={() => initiateCall(call.conversationId, other.id, other.name, call.type)}
                          >
                            {call.type === "VIDEO" ? <Video size={15} /> : <Phone size={15} />}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )
        ) : tab === "directory" ? (
          <>
          <button type="button" className="sb-org-link" onClick={() => setShowDirectory(true)}>
            <Contact size={16} /> Profiles &amp; org chart
          </button>
          {filteredUsers.length === 0 ? (
            <p className="sb-empty">No team members found</p>
          ) : (
            filteredUsers.map((user) => (
              <button key={user.id} className="sb-item" onClick={() => handleStartDirect(user.id)}>
                <Avatar userId={user.id} name={user.name} size={48} online={onlineUserIds.has(user.id)} />
                <div className="sb-item-body">
                  <div className="sb-item-top">
                    <span className="sb-item-name">{user.name}</span>
                    <span className="sb-item-role-pill">{user.role}</span>
                  </div>
                  <div className="sb-item-bottom">
                    <span className="sb-item-preview">{user.department || user.email}</span>
                  </div>
                </div>
              </button>
            ))
          )}
          </>
        ) : (
          /* Starred list */
          starredList.length === 0 ? (
            <div className="sb-empty">
              <Star size={32} style={{ opacity: 0.4, margin: "0 auto 0.5rem" }} />
              <p>No starred messages yet</p>
              <span style={{ fontSize: "0.72rem", opacity: 0.7 }}>Hover any message and click the Star icon to bookmark it.</span>
            </div>
          ) : (
            starredList.map(({ convId, convName, msg }) => (
              <button
                key={msg.id}
                className="sb-item sb-item--starred"
                onClick={() => {
                  useStore.getState().openChatAt(convId, msg.id);
                  setTab("chats");
                }}
              >
                <div className="sb-item-body">
                  <div className="sb-item-top">
                    <span className="sb-item-name" style={{ color: "var(--accent)" }}>{convName}</span>
                    <span className="sb-item-time">{relativeTime(msg.createdAt)}</span>
                  </div>
                  <span className="sb-item-sender">{msg.senderName}:</span>
                  <p className="sb-item-starred-text">{msg.content || "Attachment"}</p>
                </div>
              </button>
            ))
          )
        )}
      </div>

        </div>

        {/* Phones: new group as a floating button */}
        {tab === "chats" && userRole !== "PROVIDER" && (
          <button type="button" className="sb-fab" onClick={() => setIsGroupOpen(true)} aria-label="New group">
            <Plus size={24} />
          </button>
        )}

        {/* Phones: bottom tab bar */}
        <nav className="sb-tabbar" aria-label="Main">
          {NAV.map(({ key, label, Icon, badge }) => (
            <button
              key={key}
              type="button"
              className={`sb-tabbar-btn ${tab === key ? "sb-tabbar-btn--on" : ""}`}
              onClick={() => goTo(key)}
              aria-current={tab === key ? "page" : undefined}
            >
              <span className="sb-tabbar-icon">
                <Icon size={22} strokeWidth={tab === key ? 2.2 : 1.7} />
                {badge > 0 && <span className="sb-rail-badge">{badge > 99 ? "99+" : badge}</span>}
              </span>
              {label}
            </button>
          ))}
        </nav>
      </div>

      {/* You: profile, status, appearance, admin, log out */}
      {meMenuOpen && (
        <>
          <div className="sb-me-backdrop" onClick={() => setMeMenuOpen(false)} />
          <div className="sb-me-menu" role="menu" aria-label="Your account">
            <button type="button" className="sb-me-head" onClick={() => closeMe(() => setShowProfileModal(true))}>
              <Avatar userId={userId} name={userName ?? "User"} size={46} />
              <span className="sb-me-who">
                <strong>{userName ?? "User"}</strong>
                <span>{statusLine}</span>
              </span>
              <ChevronRight size={16} />
            </button>
            <div className="sb-me-items">
              <button type="button" role="menuitem" onClick={() => closeMe(() => setShowProfileModal(true))}>
                <span className="sb-me-ico"><UserRound size={17} /></span> Edit profile &amp; photo
              </button>
              <button type="button" role="menuitem" onClick={() => closeMe(() => setShowStatusModal(true))}>
                <span className="sb-me-ico"><Smile size={17} /></span> Set status
              </button>
              <button type="button" role="menuitem" onClick={() => closeMe(() => setIsSettingsOpen(true))}>
                <span className="sb-me-ico"><Settings size={17} /></span> Settings
              </button>
              <button type="button" role="menuitem" onClick={() => closeMe(toggleTheme)}>
                <span className="sb-me-ico">{theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}</span>
                {theme === "dark" ? "Light mode" : "Dark mode"}
              </button>
              {userRole !== "PROVIDER" && (
                <button type="button" role="menuitem" onClick={() => closeMe(() => setIsChannelsOpen(true))}>
                  <span className="sb-me-ico"><Hash size={17} /></span> Public channels
                </button>
              )}
              {userRole === "ADMIN" && (
                <button type="button" role="menuitem" onClick={() => closeMe(() => openAdmin(openReports > 0 ? "reports" : "users"))}>
                  <span className="sb-me-ico"><Shield size={17} /></span> Admin panel
                  {openReports > 0 && <span className="sb-me-count">{openReports}</span>}
                </button>
              )}
              <button type="button" role="menuitem" className="sb-me-danger" onClick={() => closeMe(handleLogout)}>
                <span className="sb-me-ico"><LogOut size={17} /></span> Log out
              </button>
            </div>
          </div>
        </>
      )}

      {isChannelsOpen && <ChannelBrowser onClose={() => setIsChannelsOpen(false)} />}

      {activityTab && (
        <ActivityPanel initialTab={activityTab} onClose={() => setActivityTab(null)} onChanged={refreshActivity} />
      )}

      {isSettingsOpen && (
        <SettingsModal onClose={() => setIsSettingsOpen(false)} theme={theme} setTheme={setTheme} />
      )}

      {/* Work Status Modal */}
      {showStatusModal && (
        <div className="sb-modal-overlay" onClick={() => setShowStatusModal(false)}>
          <div className="sb-status-modal" role="dialog" aria-modal="true" aria-label="Set work status" onClick={(e) => e.stopPropagation()}>
            <div className="sb-status-modal-header">
              <h3>Set Work Status</h3>
              <button type="button" className="sb-modal-close" onClick={() => setShowStatusModal(false)} aria-label="Close">
                <X size={16} />
              </button>
            </div>
            <div className="sb-status-options">
              {STATUS_PRESETS.map((preset) => (
                <button
                  key={preset.text}
                  type="button"
                  className={`sb-status-option ${userStatus?.text === preset.text ? "sb-status-option--active" : ""}`}
                  onClick={() => handleSelectStatus(preset)}
                >
                  <span className="sb-status-option-emoji">{preset.emoji}</span>
                  <span className="sb-status-option-text">{preset.text}</span>
                </button>
              ))}
            </div>
            {userStatus && (
              <button
                type="button"
                className="sb-clear-status-btn"
                onClick={() => handleSelectStatus(null)}
              >
                Clear status
              </button>
            )}
          </div>
        </div>
      )}

      {/* modals */}
      {showProfileModal && <ProfileEditModal onClose={() => setShowProfileModal(false)} />}
      {showDirectory && <DirectoryModal onClose={() => setShowDirectory(false)} onStartChat={handleStartDirect} />}
      <CreateGroupModal isOpen={isGroupOpen} onClose={() => setIsGroupOpen(false)} users={users.filter((u) => u.id !== userId)} onGroupCreated={handleGroupCreated} />
      <AdminPanel
        // Remount on each open so it starts on the requested tab.
        key={isAdminOpen ? `open-${adminSection}` : "closed"}
        initialSection={adminSection}
        open={isAdminOpen}
        onClose={() => setIsAdminOpen(false)}
        onUsersChanged={() => apiGet<UserResponse[]>("/api/users").then(setUsers).catch(console.error)}
      />

      <style>{`

        /* ═══ Layout: ink rail (desktop) · panel · white sheet ═══ */
        .sb { height:100%;display:flex;flex-shrink:0;background:var(--ink);position:relative; }
        .sb-rail { width:76px;display:flex;flex-direction:column;align-items:center;padding:1rem 0 1rem;gap:1.25rem;flex-shrink:0; }
        .sb-rail-logo { width:42px;height:42px;border-radius:13px;background:#fff;padding:3px;box-shadow:0 6px 18px -6px rgba(0,0,0,0.5); }
        .sb-rail-nav { display:flex;flex-direction:column;gap:0.4rem;align-items:center;flex:1 1 auto;min-height:0;overflow-y:auto;scrollbar-width:none;padding-top:2px; }
        .sb-rail-bottom { margin-top:auto;display:flex;flex-direction:column;gap:0.4rem;align-items:center; }
        .sb-rail-btn {
          position:relative;width:52px;height:52px;border-radius:16px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;
          color:var(--ink-muted);transition:background 0.18s, color 0.18s, transform 0.18s;
        }
        .sb-rail-btn:hover { background:var(--ink-hover);color:var(--ink-text); }
        .sb-rail-btn:active { transform:scale(0.95); }
        .sb-rail-btn--on { background:var(--accent);color:#fff;box-shadow:0 8px 20px -8px color-mix(in srgb, var(--accent) 80%, transparent); }
        .sb-rail-btn--on:hover { background:var(--accent);color:#fff; }
        .sb-rail-btn--sm { width:44px;height:44px;border-radius:14px; }
        .sb-rail-label { font-size:0.56rem;font-weight:600;letter-spacing:0.01em;line-height:1; }
        .sb-rail-btn--sm .sb-rail-label { display:none; }
        .sb-rail-badge {
          position:absolute;top:4px;right:4px;min-width:18px;height:18px;padding:0 5px;border-radius:999px;
          background:var(--danger);color:#fff;font-size:0.625rem;font-weight:700;display:flex;align-items:center;justify-content:center;
          box-shadow:0 0 0 2px var(--ink);line-height:1;
        }
        .sb-rail-me { position:relative;margin-top:0.35rem;border-radius:50%;padding:2px;box-shadow:0 0 0 2px var(--ink-line);transition:box-shadow 0.18s; }
        .sb-rail-me:hover, .sb-rail-me[aria-expanded="true"] { box-shadow:0 0 0 2px var(--accent); }
        .sb-rail-me-status { position:absolute;right:-4px;bottom:-3px;font-size:0.8rem;line-height:1; }

        .sb-rail-sep { display:block;width:28px;height:1px;background:var(--ink-line);margin:0.35rem auto; }
        .sb-rail-btn--filter .sb-rail-label { max-width:62px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap; }
        .sb-rail-badge--soft { background:rgba(255,255,255,0.16);color:#fff; }
        .sb-panel {
          width:344px;display:flex;flex-direction:column;min-height:0;background:var(--bg-primary);
          border-radius:28px 0 0 28px;overflow:hidden;border-right:1px solid var(--border);
        }
        .sb-head { padding:1.25rem 1.25rem 0.25rem;flex-shrink:0; }
        .sb-head-row { display:flex;align-items:center;gap:0.6rem;min-height:44px; }
        .sb-title { flex:1;min-width:0;margin:0;font-size:1.5rem;font-weight:700;letter-spacing:-0.025em;color:var(--text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis; }
        .sb-head-actions { display:flex;align-items:center;gap:0.45rem;flex-shrink:0; }
        .sb-circle-btn {
          position:relative;width:40px;height:40px;border-radius:50%;display:flex;align-items:center;justify-content:center;flex-shrink:0;
          color:var(--text-secondary);background:var(--bg-tertiary);transition:background 0.18s, color 0.18s, transform 0.18s;
        }
        .sb-circle-btn:hover { background:var(--bg-inset);color:var(--text-primary); }
        .sb-circle-btn:active { transform:scale(0.94); }
        .sb-circle-btn--accent { background:var(--accent);color:#fff; }
        .sb-circle-btn--accent:hover { background:var(--accent-hover);color:#fff; }
        .sb-circle-btn .sb-rail-badge { top:-3px;right:-3px;box-shadow:0 0 0 2px var(--bg-primary); }
        .sb-head-me { border-radius:50%;flex-shrink:0; }
        .sb-phone-only { display:none !important; }
        .sb-fab { display:none; }

        /* People online (stories row) */
        .sb-people { display:flex;gap:0.85rem;overflow-x:auto;padding:1rem 0.1rem 0.6rem;scrollbar-width:none; }
        .sb-people::-webkit-scrollbar { display:none; }
        .sb-person { display:flex;flex-direction:column;align-items:center;gap:0.4rem;flex-shrink:0;width:58px;animation:jc-rise 0.35s ease both; }
        .sb-person-ring { position:relative;padding:2.5px;border-radius:50%;background:conic-gradient(from 210deg, #26b3a0, #7fe0cf, #f6c453, #26b3a0);transition:transform 0.18s; }
        .sb-person-ring > .av-wrap { box-shadow:0 0 0 2.5px var(--bg-primary);border-radius:50%; }
        .sb-person:hover .sb-person-ring { transform:translateY(-2px); }
        .sb-person-ring--me { background:var(--border); }
        .sb-person-add {
          position:absolute;right:-1px;bottom:-1px;width:19px;height:19px;border-radius:50%;background:var(--text-primary);color:var(--bg-primary);
          display:flex;align-items:center;justify-content:center;font-size:0.65rem;box-shadow:0 0 0 2px var(--bg-primary);
        }
        .sb-person-name { font-size:0.74rem;font-weight:500;color:var(--text-secondary);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap; }
        .sb-people-empty { align-self:center;font-size:0.76rem;color:var(--text-faint);white-space:nowrap; }

        /* The sheet that holds the list */
        .sb-sheet { flex:1;min-height:0;display:flex;flex-direction:column;background:var(--bg-primary); }
        .sb-sheet-handle { display:none; }
        .sb-search { margin:0.35rem 1.25rem 0.6rem;position:relative; }
        .sb-search-icon { position:absolute;left:0.95rem;top:50%;transform:translateY(-50%);color:var(--text-faint);pointer-events:none; }
        .sb-search input {
          width:100%;height:44px;padding:0 4.2rem 0 2.6rem;background:var(--bg-input);border:1.5px solid transparent;border-radius:14px;
          font-size:0.875rem;color:var(--text-primary);transition:border-color 0.18s, background 0.18s, box-shadow 0.18s;
        }
        .sb-search input::placeholder { color:var(--text-faint); }
        .sb-search input:focus { border-color:var(--accent);background:var(--bg-primary);box-shadow:0 0 0 4px var(--accent-soft);outline:none; }
        .sb-search-all {
          position:absolute;right:0.5rem;top:50%;transform:translateY(-50%);padding:0.2rem 0.5rem;border-radius:8px;border:1px solid var(--border);
          background:var(--bg-primary);color:var(--text-muted);font-size:0.66rem;font-weight:700;cursor:pointer;white-space:nowrap;letter-spacing:0.02em;
        }
        .sb-search-all:hover { color:var(--accent);border-color:var(--accent); }

        .sb-list { flex:1;overflow-y:auto;padding:0.15rem 0.6rem 0.75rem;animation:jc-rise 0.25s ease both; }

        /* Chat rows */
        .sb-item {
          display:flex;align-items:center;gap:0.85rem;padding:0.7rem 0.7rem;border-radius:18px;text-align:left;width:100%;cursor:pointer;
          transition:background 0.15s;
        }
        .sb-item:hover { background:var(--bg-hover); }
        .sb-item--active { background:var(--bg-active) !important; }
        .sb-item--active .sb-item-name { color:var(--accent-hover); }
        .sb-group-icon {
          width:48px;height:48px;border-radius:50%;background:linear-gradient(135deg, var(--accent-soft), var(--accent-muted));color:var(--accent);
          display:flex;align-items:center;justify-content:center;flex-shrink:0;
        }
        .sb-item-name { font-size:0.95rem;font-weight:600;color:var(--text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;letter-spacing:-0.01em; }
        .sb-item-time { font-size:0.7rem;color:var(--text-faint);flex-shrink:0;font-weight:500; }
        .sb-item-preview { font-size:0.8rem;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;min-width:0; }
        .sb-badge {
          background:var(--danger);color:#fff;font-size:0.68rem;font-weight:700;min-width:20px;height:20px;padding:0 6px;border-radius:999px;
          display:inline-flex;align-items:center;justify-content:center;line-height:1;
        }
        .sb-badge--muted { background:var(--bg-inset);color:var(--text-muted); }

        /* Phones: bottom tab bar (hidden on desktop) */
        .sb-tabbar { display:none; }

        /* "Me" menu */
        .sb-me-backdrop { position:fixed;inset:0;z-index:1400; }
        .sb-me-menu {
          position:fixed;left:84px;bottom:14px;z-index:1401;width:280px;padding:0.5rem;border-radius:20px;
          background:var(--surface-elevated);border:1px solid var(--border);box-shadow:var(--shadow-xl);animation:jc-pop 0.16s ease both;
        }
        .sb-me-head { width:100%;display:flex;align-items:center;gap:0.75rem;padding:0.6rem;border-radius:14px;text-align:left;color:var(--text-muted); }
        .sb-me-head:hover { background:var(--bg-hover); }
        .sb-me-who { flex:1;min-width:0;display:flex;flex-direction:column; }
        .sb-me-who strong { font-size:0.95rem;color:var(--text-primary);font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap; }
        .sb-me-who span { font-size:0.76rem;color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap; }
        .sb-me-items { display:flex;flex-direction:column;border-top:1px solid var(--border);margin-top:0.35rem;padding-top:0.35rem; }
        .sb-me-items button { display:flex;align-items:center;gap:0.7rem;padding:0.5rem 0.6rem;border-radius:12px;font-size:0.86rem;font-weight:500;color:var(--text-primary);text-align:left; }
        .sb-me-items button:hover { background:var(--bg-hover); }
        .sb-me-ico { width:34px;height:34px;border-radius:50%;background:var(--bg-tertiary);color:var(--text-secondary);display:flex;align-items:center;justify-content:center;flex-shrink:0; }
        .sb-me-count { margin-left:auto;background:var(--danger);color:#fff;font-size:0.68rem;font-weight:700;padding:0.1rem 0.45rem;border-radius:999px; }
        .sb-me-danger { color:var(--danger) !important; }
        .sb-me-danger .sb-me-ico { background:var(--danger-soft);color:var(--danger); }

        /* ═══ Phones: ink header + white sheet + bottom tab bar ═══ */
        @media (max-width: 768px) {
          .sb { flex-direction:column;width:100%; }
          .sb-rail { display:none; }
          .sb-panel { width:100%;flex:1;border-radius:0;border-right:none;background:var(--ink); }
          .sb-phone-only { display:flex !important; }
          .sb-desktop-only { display:none !important; }
          .sb-panel { position:relative; }
          .sb-fab {
            display:flex;position:absolute;right:1.1rem;bottom:calc(78px + env(safe-area-inset-bottom));z-index:5;width:56px;height:56px;border-radius:18px;
            align-items:center;justify-content:center;background:var(--accent-gradient);color:#fff;
            box-shadow:0 14px 30px -12px color-mix(in srgb, var(--accent) 90%, transparent);transition:transform 0.18s;
          }
          .sb-fab:active { transform:scale(0.94); }
          .sb-head { padding:max(env(safe-area-inset-top), 0.85rem) 1.1rem 0.4rem;color:var(--ink-text); }
          .sb-title { text-align:center;font-size:1.15rem;font-weight:600;color:var(--ink-text);letter-spacing:-0.01em; }
          .sb-circle-btn { background:transparent;color:var(--ink-text);box-shadow:inset 0 0 0 1.5px var(--ink-line); }
          .sb-circle-btn:hover { background:var(--ink-hover);color:var(--ink-text); }
          .sb-circle-btn--accent { background:var(--accent);box-shadow:none; }
          .sb-circle-btn .sb-rail-badge { box-shadow:0 0 0 2px var(--ink); }
          .sb-person-ring > .av-wrap { box-shadow:0 0 0 2.5px var(--ink); }
          .sb-person-ring--me { background:var(--ink-line); }
          .sb-person-add { background:#fff;color:var(--ink);box-shadow:0 0 0 2px var(--ink); }
          .sb-person-name { color:var(--ink-text); }
          .sb-people-empty { color:var(--ink-muted); }
          .sb-person .av-dot { border-color:var(--ink) !important; }
          .sb-sheet { border-radius:32px 32px 0 0;margin-top:0.35rem;box-shadow:0 -10px 30px -12px rgba(0,0,0,0.35); }
          .sb-sheet-handle { display:block;width:36px;height:4px;border-radius:4px;background:var(--bg-inset);margin:0.6rem auto 0.4rem; }
          .sb-search { margin:0.35rem 1.1rem 0.5rem; }
          .sb-search-all { display:none; }
          .sb-search input { padding-right:1rem;font-size:16px; }
          .sb-list { padding:0 0.5rem 0.5rem; }
          .sb-item { padding:0.75rem 0.7rem;gap:0.9rem; }
          .sb-item-name { font-size:1.02rem; }
          .sb-tabbar {
            display:flex;justify-content:space-around;background:var(--bg-primary);border-top:1px solid var(--border);
            padding:0.45rem 0.25rem max(env(safe-area-inset-bottom), 0.55rem);flex-shrink:0;
          }
          .sb-tabbar-btn { flex:1;display:flex;flex-direction:column;align-items:center;gap:0.25rem;font-size:0.72rem;font-weight:500;color:var(--text-muted);padding:0.25rem 0; }
          .sb-tabbar-btn--on { color:var(--accent);font-weight:700; }
          .sb-tabbar-icon { position:relative;display:flex; }
          .sb-tabbar-icon .sb-rail-badge { top:-6px;right:-12px;box-shadow:0 0 0 2px var(--bg-primary); }
          .sb-me-menu { left:auto;right:12px;bottom:auto;top:calc(max(env(safe-area-inset-top), 0.85rem) + 52px);width:min(300px, calc(100vw - 24px)); }
        }
        .sb-org-link { display:flex;align-items:center;gap:0.5rem;width:calc(100% - 0.5rem);margin:0.25rem;padding:0.6rem 0.75rem;border-radius:10px;border:1px dashed var(--border);background:var(--bg-secondary);color:var(--accent);font-size:0.84rem;font-weight:600;cursor:pointer; }
        .sb-org-link:hover { background:var(--accent-soft); }
        .sb-empty { padding:3rem 1rem;text-align:center;font-size:0.8125rem;color:var(--text-faint); }
        .sb-tfilter { display:flex;gap:0.35rem;padding:0.4rem 0.75rem 0.5rem;overflow-x:auto;scrollbar-width:none; }
        .sb-tfilter::-webkit-scrollbar { display:none; }
        .sb-tfilter-btn { display:inline-flex;align-items:center;gap:0.3rem;flex-shrink:0;padding:0.25rem 0.65rem;border-radius:999px;border:1px solid var(--border);background:var(--bg-primary);color:var(--text-secondary);font-size:0.74rem;font-weight:600;cursor:pointer;white-space:nowrap; }
        .sb-tfilter-btn--on { background:var(--accent);border-color:var(--accent);color:#fff; }
        .sb-tfilter-dot { width:8px;height:8px;border-radius:50%; }
        .sb-item-tags { display:flex;align-items:center;gap:0.25rem;margin-top:0.3rem;overflow:hidden; }
        .sb-item-tags-more { font-size:0.68rem;font-weight:700;color:var(--text-muted); }
        .sb-activity-btn { position:relative; }
        .sb-activity-badge {
          position:absolute;top:-5px;right:-5px;min-width:17px;height:17px;padding:0 4px;border-radius:999px;
          background:var(--danger);color:#fff;font-size:0.625rem;font-weight:700;display:flex;align-items:center;justify-content:center;
          border:2px solid var(--bg-primary);
        }
        .sb-item-row { position:relative; }
        .sb-item-row .sb-item { padding-right:1.9rem; }
        .sb-item-menu-btn {
          position:absolute;right:0.3rem;top:50%;transform:translateY(-50%);width:26px;height:26px;border-radius:8px;
          display:flex;align-items:center;justify-content:center;color:var(--text-muted);background:var(--bg-primary);
          border:1px solid var(--border);opacity:0;cursor:pointer;transition:opacity 0.12s;
        }
        .sb-item-row:hover .sb-item-menu-btn, .sb-item-menu-btn:focus-visible, .sb-item-menu-btn--open { opacity:1; }
        .sb-menu-backdrop { position:fixed;inset:0;z-index:49; }
        .sb-item-menu {
          position:absolute;right:0.3rem;top:calc(50% + 16px);z-index:50;min-width:170px;padding:4px;
          background:var(--bg-primary);border:1px solid var(--border);border-radius:10px;
          box-shadow:var(--shadow-lg, 0 12px 32px rgba(0,0,0,0.18));display:flex;flex-direction:column;
        }
        .sb-item-menu button {
          display:flex;align-items:center;gap:0.5rem;padding:0.45rem 0.6rem;border-radius:7px;font-size:0.8125rem;
          color:var(--text-primary);text-align:left;cursor:pointer;
        }
        .sb-item-menu button:hover { background:var(--bg-hover); }
        .sb-archived-row {
          display:flex;align-items:center;gap:0.6rem;width:100%;padding:0.55rem 0.75rem;border-radius:10px;
          font-size:0.8125rem;font-weight:600;color:var(--text-secondary);cursor:pointer;
        }
        .sb-archived-row:hover { background:var(--bg-hover); }
        .sb-archived-row span:nth-child(2) { flex:1;text-align:left; }
        .sb-archived-count { font-size:0.72rem;color:var(--accent);font-weight:700; }
        .sb-draft-label { color:var(--danger);font-weight:600; }
        .sb-call-item { cursor:default; }
        .sb-call-meta { display:inline-flex;align-items:center;gap:0.3rem; }
        .sb-call-missed { color:var(--danger) !important; }
        .sb-call-btn {
          width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;
          color:var(--accent);background:var(--accent-soft);cursor:pointer;
        }
        .sb-call-btn:hover { background:var(--accent-muted); }
        .sb-item-avatar { flex-shrink:0; }
        .sb-item-body { flex:1;min-width:0;display:flex;flex-direction:column;gap:0.15rem; }
        .sb-item-top { display:flex;align-items:center;justify-content:space-between; }
        .sb-item-bottom { display: flex; align-items: center; justify-content: space-between; margin-top: 0.1rem; }
        .sb-item-indicators { display: flex; align-items: center; gap: 0.35rem; }
        .sb-muted-icon { color: var(--text-muted); }
        .sb-item-role-pill { font-size:0.625rem;font-weight:600;color:var(--accent);background:var(--accent-soft);padding:0.1rem 0.4rem;border-radius:4px;flex-shrink:0; }
        .sb-item-status-pill {
          font-size: 0.65rem; font-weight: 600; background: var(--bg-tertiary);
          padding: 1px 6px; border-radius: 999px; color: var(--text-secondary);
          white-space: nowrap; flex-shrink: 0; display: inline-flex; align-items: center; gap: 3px;
        }

        .sb-item--starred { flex-direction:column;align-items:flex-start;gap:0.25rem;padding:0.65rem 0.75rem;border-bottom:1px solid var(--border-subtle); }
        .sb-item-sender { font-size:0.75rem;font-weight:600;color:var(--text-secondary); }
        .sb-item-starred-text { font-size:0.8125rem;color:var(--text-primary);margin:0;line-height:1.35;word-break:break-word;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden; }

        /* Work Status Modal */
        .sb-modal-overlay {
          position: fixed; inset: 0; background: rgba(0, 0, 0, 0.45);
          backdrop-filter: blur(2px); z-index: 1500;
          display: flex; align-items: center; justify-content: center;
        }
        .sb-status-modal {
          width: 90%; max-width: 320px; background: var(--surface-card, #ffffff);
          border: 1px solid var(--border, #e2e8f0); border-radius: 16px;
          box-shadow: var(--shadow-xl); padding: 1rem; display: flex; flex-direction: column; gap: 0.75rem;
        }
        .sb-status-modal-header {
          display: flex; align-items: center; justify-content: space-between;
        }
        .sb-status-modal-header h3 {
          font-size: 0.9375rem; font-weight: 700; color: var(--text-primary); margin: 0;
        }
        .sb-modal-close {
          background: none; border: none; color: var(--text-muted); cursor: pointer; padding: 4px; border-radius: 6px;
        }
        .sb-modal-close:hover { background: var(--bg-tertiary); color: var(--text-primary); }
        .sb-status-options {
          display: flex; flex-direction: column; gap: 0.35rem;
        }
        .sb-status-option {
          display: flex; align-items: center; gap: 0.75rem; padding: 0.55rem 0.75rem;
          border-radius: 10px; border: 1px solid transparent; background: var(--bg-secondary);
          color: var(--text-primary); font-size: 0.84375rem; font-weight: 500; cursor: pointer;
          transition: all 0.12s; text-align: left;
        }
        .sb-status-option:hover {
          background: var(--bg-tertiary); border-color: var(--border);
        }
        .sb-status-option--active {
          background: var(--accent-soft); color: var(--accent); border-color: var(--accent-deep); font-weight: 700;
        }
        .sb-status-option-emoji { font-size: 1.1rem; }
        .sb-clear-status-btn {
          border: none; background: transparent; color: var(--danger, #ef4444);
          font-size: 0.78125rem; font-weight: 600; padding: 0.4rem; cursor: pointer;
          text-align: center; border-radius: 6px;
        }
        .sb-clear-status-btn:hover { background: var(--danger-soft, #fee2e2); }
      `}</style>
    </aside>
  );
}
