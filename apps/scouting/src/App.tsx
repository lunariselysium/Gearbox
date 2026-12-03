// SPDX-License-Identifier: AGPL-3.0-only
import { pageTeamId, pageTeamNumber, teamKey } from "@g3/site-config";
import { versionLabel } from "@g3/site-config/versions";
import {
  AppNavBar,
  Button,
  Card,
  PageLoading,
  PersonPicker,
  Page as SharedPage,
  TextField,
  inputClass,
  linkWith,
  usePageTeamAvatar,
  useQuestions,
  useTeamNames,
} from "@g3/ui";
import {
  FIELD_DRAWING_TYPE,
  createFieldDrawing,
  fieldDrawingFile,
} from "@g3/worker-scouting/field-drawing";
import {
  ArrowRight,
  Camera,
  CirclePlus,
  Image,
  ImagePlus,
  Loader2,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Monitor,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Search,
  Target,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import {
  type ComponentType,
  type PointerEvent as ReactPointerEvent,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Analysis } from "./Analysis";
import { type EngagementSettings, EngagementSettingsPanel } from "./EngagementSettings";
import { MatchPredictions } from "./Game";
import { Operations } from "./Operations";
import { ScoutingAdminPage, ScoutingForms } from "./ScoutingForms";
import { SortableTierRow, SortableTiers } from "./SortableTiers";
import { VectorFieldMapEditor } from "./VectorFieldMapEditor";
import { API_URL, api } from "./api";
import { fieldDrawingImage, sharedFieldSvg } from "./field-drawing-view";
import { clearInputError, showTeamNumberError } from "./input-validation";
import {
  deleteLocalFieldMap,
  getFieldMapPreset,
  listLocalFieldMaps,
  saveFieldMapPreset,
  saveLocalFieldMap,
} from "./local-field-maps";
import { TierListAutosave } from "./tier-list-autosave";
import {
  type ParsedTrajectory,
  parseTrajectoryFile,
  trajectoryToDrawing,
} from "./trajectory-files";

type Page = "forms" | "predictions" | "admin" | "analysis" | "service" | "autos" | "tiers" | "maps";
type User = {
  userId: string;
  displayName: string;
  email: string;
  isAdmin: boolean;
  isG3IdAdmin: boolean;
  isHelper: boolean;
  engagement: EngagementSettings;
};
type Tier = { id: string; name: string; color: string; items: string[] };
type TierList = {
  id?: string;
  name: string;
  description: string;
  tiers: Tier[];
  updatedAt?: number;
};
type FieldMap = {
  id: string;
  name: string;
  eventName: string;
  notes: string;
  imageUrl: string;
  image?: Blob;
  updatedAt: number;
  shared?: boolean;
  createdBy?: string;
};
type G3IdAccount = { id: string; email: string; displayName: string };
type AutoRoutine = {
  id: string;
  name: string;
  team: string;
  description: string;
  steps: string[];
  imageUrl: string | null;
  updatedAt: number;
};
type RobotTeam = {
  id: string;
  teamName: string;
  summary: string;
  images: { id: string; url: string; createdAt: number }[];
  updatedAt: number;
};
type StrategyAnnouncement = {
  id: string;
  message: string;
  created_by_name: string;
  created_at: number;
  expires_at: number;
};

function AnnouncementBanner() {
  const [announcements, setAnnouncements] = useState<StrategyAnnouncement[]>([]);
  useEffect(() => {
    const load = () =>
      api<{ announcements: StrategyAnnouncement[] }>("/announcements/active")
        .then((result) => setAnnouncements(result.announcements))
        .catch(() => undefined);
    load();
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 30_000);
    return () => window.clearInterval(interval);
  }, []);
  useEffect(() => {
    if (!announcements.length) return;
    const nextExpiry = Math.min(...announcements.map((announcement) => announcement.expires_at));
    const timeout = window.setTimeout(
      () => setAnnouncements((items) => items.filter((item) => item.expires_at > Date.now())),
      Math.max(0, nextExpiry - Date.now() + 25),
    );
    return () => window.clearTimeout(timeout);
  }, [announcements]);
  if (!announcements.length) return null;
  return (
    <div className="strategy-announcements" role="status" aria-live="polite">
      {announcements.map((announcement) => (
        <div key={announcement.id}>
          <strong>{announcement.message}</strong>
          <span>{announcement.created_by_name}</span>
        </div>
      ))}
    </div>
  );
}

/** The team's avatar (Team Appearance); G3's own on the site team's pages, otherwise none. */
function TeamLogo({ size = 20, className = "" }: { size?: number; className?: string }) {
  const avatar = usePageTeamAvatar();
  const src = avatar || (pageTeamId === teamKey ? `${import.meta.env.BASE_URL}g3.png` : "");
  if (!src) return null;
  return (
    <img
      className={`g3-icon ${className}`}
      src={src}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
    />
  );
}

const defaultTiers: Tier[] = [
  { id: crypto.randomUUID(), name: "S", color: "#ef5350", items: [] },
  { id: crypto.randomUUID(), name: "A", color: "#ff9f43", items: [] },
  { id: crypto.randomUUID(), name: "B", color: "#feca57", items: [] },
  { id: crypto.randomUUID(), name: "C", color: "#66bb6a", items: [] },
];

const DRAWING_COLORS = ["#e53935", "#2e7d32", "#f9a825", "#ec407a"];
const DRAW_LINE_WIDTH = 8;
const ARROW_LINE_WIDTH = 3;
const DRAWING_HISTORY_LIMIT = 20;
const TIER_COLORS = [
  "#ef5350",
  "#ff7043",
  "#ff9f43",
  "#feca57",
  "#66bb6a",
  "#26a69a",
  "#42a5f5",
  "#5c6bc0",
  "#ab47bc",
  "#78909c",
];

function drawingColorAt(hex: string, progress: number) {
  const value = Number.parseInt(hex.slice(1), 16);
  const normalized = Math.max(0, Math.min(1, progress));
  const channel = (shift: number) => {
    const base = (value >> shift) & 255;
    if (normalized < 0.5) return Math.round(base + (255 - base) * (0.32 * (1 - normalized * 2)));
    return Math.round(base * (1 - 0.42 * ((normalized - 0.5) * 2)));
  };
  return `rgb(${channel(16)}, ${channel(8)}, ${channel(0)})`;
}

function timeAgo(timestamp?: number) {
  if (!timestamp) return "Unsaved";
  const minutes = Math.floor((Date.now() - timestamp) / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(timestamp).toLocaleDateString();
}

function EmptyState({
  icon: Icon,
  title,
  action,
}: {
  icon: ComponentType<{ size?: number }>;
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <Icon size={26} />
      </div>
      {title && <h3>{title}</h3>}
      {action}
    </div>
  );
}

function TierLists() {
  const [lists, setLists] = useState<TierList[]>([]);
  const [current, setCurrent] = useState<TierList>({
    id: crypto.randomUUID(),
    name: "2026 Team Rankings",
    description: "Overall event pick-list discussion",
    tiers: defaultTiers,
  });
  const [newItem, setNewItem] = useState("");
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState("");
  const storedIds = useRef(new Set<string>());
  const observed = useRef(current);
  const [autosave] = useState(
    () =>
      new TierListAutosave<TierList>(async (id, value) => {
        const exists = storedIds.current.has(id);
        await api(exists ? `/tier-lists/${encodeURIComponent(id)}` : "/tier-lists", {
          method: exists ? "PUT" : "POST",
          body: JSON.stringify(value),
        });
        storedIds.current.add(id);
      }),
  );
  const [saveStatus, setSaveStatus] = useState(autosave.status);
  const [dragged, setDragged] = useState<{ tierId: string; item: string } | null>(null);

  const load = useCallback(async () => {
    const data = await api<{ tierLists: TierList[] }>("/tier-lists");
    setLists(data.tierLists);
    storedIds.current = new Set(data.tierLists.map((list) => list.id as string));
    if (data.tierLists[0]) {
      observed.current = data.tierLists[0];
      setCurrent(data.tierLists[0]);
    }
    setLoadError("");
    setReady(true);
  }, []);

  useEffect(() => {
    load().catch(() => setLoadError("Could not load tier lists. Please try again."));
  }, [load]);

  useEffect(() => autosave.subscribe(setSaveStatus), [autosave]);

  useEffect(() => {
    if (!ready || current === observed.current) return;
    observed.current = current;
    autosave.enqueue(current.id as string, current);
    setLists((values) => [current, ...values.filter((list) => list.id !== current.id)]);
  }, [autosave, current, ready]);

  useEffect(() => {
    const warnIfPending = (event: BeforeUnloadEvent) => {
      if (!autosave.status.pending) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnIfPending);
    return () => {
      window.removeEventListener("beforeunload", warnIfPending);
      void autosave.flush();
    };
  }, [autosave]);

  function updateTier(tierId: string, patch: Partial<Tier>) {
    setCurrent((value) => ({
      ...value,
      tiers: value.tiers.map((tier) => (tier.id === tierId ? { ...tier, ...patch } : tier)),
    }));
  }

  function addItem() {
    const item = newItem.trim();
    if (!item || !current.tiers[0]) return;
    updateTier(current.tiers[0].id, { items: [...current.tiers[0].items, item] });
    setNewItem("");
  }

  function drop(targetTierId: string, targetIndex?: number, source = dragged) {
    if (!source) return;
    setCurrent((value) => ({
      ...value,
      tiers: value.tiers.map((tier) => {
        if (tier.id === targetTierId) {
          const sourceIndex = tier.items.indexOf(source.item);
          const items = tier.items.filter((item) => item !== source.item);
          let insertAt = targetIndex ?? tier.items.length;
          if (tier.id === source.tierId && sourceIndex >= 0 && sourceIndex < insertAt) {
            insertAt--;
          }
          items.splice(insertAt, 0, source.item);
          return { ...tier, items };
        }
        if (tier.id === source.tierId) {
          return { ...tier, items: tier.items.filter((item) => item !== source.item) };
        }
        return tier;
      }),
    }));
    setDragged(null);
  }

  if (loadError)
    return (
      <div role="alert">
        {loadError}{" "}
        <Button
          onClick={() =>
            load().catch(() => setLoadError("Could not load tier lists. Please try again."))
          }
        >
          Retry
        </Button>
      </div>
    );
  if (!ready) return <PageLoading />;

  return (
    <SharedPage
      title={<>Tier Lists</>}
      width="wide"
      className="scouting-page-frame"
      contentClassName="page tier-lists-page"
      actions=<div className="heading-actions">
        <select
          className={inputClass}
          aria-label="Select tier list"
          value={current.id ?? "new"}
          onChange={(event) => {
            const selected = lists.find((list) => list.id === event.target.value);
            if (selected) {
              observed.current = selected;
              setCurrent(selected);
            }
          }}
        >
          {!lists.some((list) => list.id === current.id) && (
            <option value={current.id}>{current.name}</option>
          )}
          {lists.map((list) => (
            <option key={list.id} value={list.id}>
              {list.name}
            </option>
          ))}
        </select>
        <Button
          variant="secondary"
          type="button"
          onClick={() =>
            setCurrent({
              id: crypto.randomUUID(),
              name: "Untitled tier list",
              description: "",
              tiers: defaultTiers.map((tier) => ({
                ...tier,
                id: crypto.randomUUID(),
                items: [],
              })),
            })
          }
        >
          <Plus size={17} /> New
        </Button>
        <span role="status" aria-live="polite">
          {saveStatus.error
            ? `Could not save: ${saveStatus.error} Retrying automatically.`
            : saveStatus.pending || saveStatus.saving
              ? "Saving…"
              : storedIds.current.has(current.id as string)
                ? "All changes saved"
                : "Changes save automatically"}
        </span>
      </div>
    >
      <Card className="editor-card">
        <div className="list-meta">
          <TextField
            kind="title"
            className="title-input"
            value={current.name}
            onChange={(event) => setCurrent({ ...current, name: event.target.value })}
            aria-label="Tier list name"
          />
        </div>
        <div className="add-row">
          <TextField
            kind="strategy"
            value={newItem}
            onChange={(event) => setNewItem(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && addItem()}
            placeholder="Add a team or strategy item…"
          />
          <button type="button" onClick={addItem}>
            <CirclePlus size={18} /> Add to top tier
          </button>
        </div>
        <SortableTiers
          ids={current.tiers.map((tier) => tier.id)}
          onMove={(from, to) =>
            setCurrent((value) => {
              const tiers = [...value.tiers];
              const [moved] = tiers.splice(from, 1);
              tiers.splice(to, 0, moved);
              return { ...value, tiers };
            })
          }
        >
          {current.tiers.map((tier) => (
            <SortableTierRow
              id={tier.id}
              name={tier.name}
              key={tier.id}
              onItemDrop={() => drop(tier.id)}
            >
              {(handle) => (
                <>
                  <div className="tier-label" style={{ background: tier.color }}>
                    <div className="tier-label-heading">
                      {handle}
                      <TextField
                        variant="plain"
                        kind="tier"
                        value={tier.name}
                        onChange={(event) => updateTier(tier.id, { name: event.target.value })}
                        aria-label="Tier name"
                      />
                    </div>
                    <div className="tier-color-options" aria-label={`${tier.name} color`}>
                      {TIER_COLORS.map((option) => (
                        <button
                          type="button"
                          key={option}
                          className={tier.color === option ? "selected" : ""}
                          style={{ backgroundColor: option }}
                          aria-label={`Set ${tier.name} to ${option}`}
                          aria-pressed={tier.color === option}
                          onClick={() => updateTier(tier.id, { color: option })}
                        />
                      ))}
                    </div>
                  </div>
                  <div className="tier-items">
                    {tier.items.map((item, index) => (
                      <div
                        className="tier-chip"
                        draggable
                        key={item}
                        onDragStart={(event) => {
                          event.dataTransfer.effectAllowed = "move";
                          event.dataTransfer.setData("text/plain", item);
                          setDragged({ tierId: tier.id, item });
                        }}
                        onDragEnd={() => setDragged(null)}
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          const bounds = event.currentTarget.getBoundingClientRect();
                          const after = event.clientX >= bounds.left + bounds.width / 2;
                          drop(tier.id, index + (after ? 1 : 0));
                        }}
                      >
                        <span>{item}</span>
                        <div className="tier-move-controls" draggable={false}>
                          <button
                            type="button"
                            disabled={index === 0}
                            aria-label={`Move ${item} left`}
                            onClick={() => drop(tier.id, index - 1, { tierId: tier.id, item })}
                          >
                            ←
                          </button>
                          <button
                            type="button"
                            disabled={index === tier.items.length - 1}
                            aria-label={`Move ${item} right`}
                            onClick={() => drop(tier.id, index + 2, { tierId: tier.id, item })}
                          >
                            →
                          </button>
                          <select
                            className={inputClass}
                            value={tier.id}
                            aria-label={`Move ${item} to tier`}
                            onChange={(event) =>
                              drop(event.target.value, undefined, { tierId: tier.id, item })
                            }
                          >
                            {current.tiers.map((target) => (
                              <option key={target.id} value={target.id}>
                                {target.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${item}`}
                          onClick={() =>
                            updateTier(tier.id, {
                              items: tier.items.filter((value) => value !== item),
                            })
                          }
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ))}
                    {!tier.items.length && <span className="drop-hint">Drop entries here</span>}
                  </div>
                </>
              )}
            </SortableTierRow>
          ))}
        </SortableTiers>
        <button
          type="button"
          className="add-tier-button"
          onClick={() =>
            setCurrent((value) => ({
              ...value,
              tiers: [
                ...value.tiers,
                { id: crypto.randomUUID(), name: "New", color: "#78909c", items: [] },
              ],
            }))
          }
        >
          <Plus size={16} /> Add tier
        </button>
      </Card>
    </SharedPage>
  );
}

function MapCanvas(props: { onSaved: () => Promise<void>; editingMap: FieldMap | null }) {
  const [legacy, setLegacy] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    setLegacy(null);
    if (props.editingMap?.image) {
      setLegacy(props.editingMap.image.type !== FIELD_DRAWING_TYPE);
      return;
    }
    void getFieldMapPreset()
      .then(async (preset) => {
        const custom =
          preset &&
          (preset.type !== "image/svg+xml" || (await preset.text()) !== (await sharedFieldSvg()));
        if (active) setLegacy(Boolean(custom));
      })
      .catch(() => {
        if (active) setLegacy(false);
      });
    return () => {
      active = false;
    };
  }, [props.editingMap]);
  if (legacy === null) return <p>Loading field?</p>;
  return legacy ? (
    <LegacyMapCanvas {...props} />
  ) : (
    <VectorFieldMapEditor
      key={props.editingMap?.id ?? "new"}
      map={props.editingMap}
      onSaved={props.onSaved}
    />
  );
}

function LegacyMapCanvas({
  onSaved,
  editingMap,
}: {
  onSaved: () => Promise<void>;
  editingMap: FieldMap | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const activePointer = useRef<number | null>(null);
  const lastDrawPoint = useRef<{ x: number; y: number } | null>(null);
  const currentStroke = useRef<{
    points: { x: number; y: number }[];
    color: string;
    size: number;
    mode: "draw" | "sotm";
  } | null>(null);
  const drawingProgress = useRef(0);
  const shapeStart = useRef<{ x: number; y: number } | null>(null);
  const shapePreview = useRef<ImageData | null>(null);
  const history = useRef<{ image: ImageData; progress: number }[]>([]);
  const [hasImage, setHasImage] = useState(false);
  const [color, setColor] = useState(DRAWING_COLORS[0]);
  const [tool, setTool] = useState<"draw" | "arrow" | "sotm">("draw");
  const [name, setName] = useState("");
  const [eventName, setEventName] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    document.body.classList.toggle("map-workspace-open", isFullscreen);
    return () => document.body.classList.remove("map-workspace-open");
  }, [isFullscreen]);

  useEffect(() => {
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setIsFullscreen(false);
    }
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, []);

  useEffect(() => {
    function undoWithKeyboard(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== "z") {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target?.isContentEditable ||
        target?.closest("input, textarea, select, [contenteditable='true']")
      ) {
        return;
      }
      event.preventDefault();
      undo();
    }
    window.addEventListener("keydown", undoWithKeyboard);
    return () => window.removeEventListener("keydown", undoWithKeyboard);
  }, []);

  const snapshot = useCallback(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (canvas && context) {
      history.current.push({
        image: context.getImageData(0, 0, canvas.width, canvas.height),
        progress: drawingProgress.current,
      });
      if (history.current.length > DRAWING_HISTORY_LIMIT) history.current.shift();
    }
  }, []);

  const loadImage = useCallback(
    (imageBlob: Blob, suggestedName = "") => {
      const image = new window.Image();
      image.onload = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const maxWidth = 1400;
        const isSvg = imageBlob.type === "image/svg+xml";
        const sourceWidth = isSvg ? maxWidth : image.width;
        const sourceHeight = isSvg ? (maxWidth * 9.0692) / 17.541 : image.height;
        const scale = Math.min(1, maxWidth / sourceWidth);
        canvas.width = sourceWidth * scale;
        canvas.height = sourceHeight * scale;
        canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
        const baseCanvas = document.createElement("canvas");
        baseCanvas.width = canvas.width;
        baseCanvas.height = canvas.height;
        baseCanvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
        baseCanvasRef.current = baseCanvas;
        history.current = [];
        drawingProgress.current = 0;
        snapshot();
        setHasImage(true);
        if (suggestedName) setName(suggestedName.replace(/\.[^.]+$/, ""));
        URL.revokeObjectURL(image.src);
      };
      image.src = URL.createObjectURL(imageBlob);
    },
    [snapshot],
  );

  async function loadFile(file?: File) {
    if (!file || !file.type.startsWith("image/")) return;
    await saveFieldMapPreset(file);
    loadImage(file, file.name);
  }

  const useRebuiltField = useCallback(async () => {
    const response = await fetch(`${import.meta.env.BASE_URL}field-2026.svg`);
    if (!response.ok) throw new Error("Could not load the REBUILT field.");
    const field = await response.blob();
    await saveFieldMapPreset(field);
    loadImage(field, "REBUILT field");
  }, [loadImage]);

  useEffect(() => {
    getFieldMapPreset()
      .then((preset) => {
        if (preset) loadImage(preset);
        else return useRebuiltField();
      })
      .catch(() => undefined);
  }, [loadImage, useRebuiltField]);

  useEffect(() => {
    if (!editingMap?.image) return;
    loadImage(editingMap.image);
    setName(editingMap.name);
    setEventName(editingMap.eventName);
    setNotes(editingMap.notes);
  }, [editingMap, loadImage]);

  function point(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function startDraw(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!hasImage || event.button !== 0 || activePointer.current !== null) return;
    activePointer.current = event.pointerId;
    snapshot();
    if (tool === "arrow") {
      shapeStart.current = point(event);
      const context = event.currentTarget.getContext("2d");
      if (context) {
        shapePreview.current = context.getImageData(
          0,
          0,
          event.currentTarget.width,
          event.currentTarget.height,
        );
      }
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    drawing.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    const context = event.currentTarget.getContext("2d");
    if (!context) return;
    const position = point(event);
    lastDrawPoint.current = position;
    currentStroke.current = {
      points: [position],
      color,
      size: DRAW_LINE_WIDTH,
      mode: tool === "sotm" ? "sotm" : "draw",
    };
  }

  function draw(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (event.pointerId !== activePointer.current) return;
    if (shapeStart.current && shapePreview.current) {
      const context = event.currentTarget.getContext("2d");
      if (!context) return;
      context.putImageData(shapePreview.current, 0, 0);
      paintShape(context, shapeStart.current, point(event), false);
      return;
    }
    if (!drawing.current) return;
    const context = event.currentTarget.getContext("2d");
    if (!context) return;
    const position = point(event);
    const previous = lastDrawPoint.current;
    if (!previous) {
      lastDrawPoint.current = position;
      return;
    }
    const distance = Math.hypot(position.x - previous.x, position.y - previous.y);
    if (distance < 0.5) return;
    currentStroke.current?.points.push(position);
    context.lineCap = "round";
    context.lineJoin = "round";
    context.lineWidth = DRAW_LINE_WIDTH;
    context.globalCompositeOperation = "source-over";
    context.strokeStyle = color;
    context.beginPath();
    context.moveTo(previous.x, previous.y);
    context.lineTo(position.x, position.y);
    context.stroke();
    lastDrawPoint.current = position;
  }

  function finishStroke(context: CanvasRenderingContext2D) {
    const stroke = currentStroke.current;
    currentStroke.current = null;
    if (!stroke || stroke.points.length < 2) {
      history.current.pop();
      return;
    }
    const beforeStroke = history.current[history.current.length - 1];
    if (beforeStroke) context.putImageData(beforeStroke.image, 0, 0);

    const lengths = stroke.points
      .slice(1)
      .map((point, index) =>
        Math.hypot(point.x - stroke.points[index].x, point.y - stroke.points[index].y),
      );
    const totalLength = lengths.reduce((sum, length) => sum + length, 0);
    let traveled = 0;
    context.globalCompositeOperation = "source-over";
    context.lineCap = "round";
    context.lineJoin = "round";
    context.lineWidth = stroke.size;

    lengths.forEach((length, index) => {
      const start = stroke.points[index];
      const end = stroke.points[index + 1];
      const startProgress = traveled / totalLength;
      traveled += length;
      const endProgress = traveled / totalLength;
      const gradient = context.createLinearGradient(start.x, start.y, end.x, end.y);
      gradient.addColorStop(0, drawingColorAt(stroke.color, startProgress));
      gradient.addColorStop(1, drawingColorAt(stroke.color, endProgress));
      context.strokeStyle = gradient;
      context.beginPath();
      context.moveTo(start.x, start.y);
      context.lineTo(end.x, end.y);
      context.stroke();
    });
    if (stroke.mode === "sotm") {
      const middle = stroke.points[Math.floor(stroke.points.length / 2)];
      const hub = {
        x: context.canvas.width * (middle.x < context.canvas.width / 2 ? 0.2922 : 0.7078),
        y: context.canvas.height * 0.5,
      };
      paintShootingCone(context, stroke.points, hub, stroke.color);
    }
  }

  function paintShootingCone(
    context: CanvasRenderingContext2D,
    path: { x: number; y: number }[],
    hub: { x: number; y: number },
    coneColor: string,
  ) {
    context.save();
    context.globalCompositeOperation = "source-over";
    const routeStart = path[0];
    const gradient = context.createLinearGradient(routeStart.x, routeStart.y, hub.x, hub.y);
    gradient.addColorStop(0, drawingColorAt(coneColor, 0));
    gradient.addColorStop(0.72, drawingColorAt(coneColor, 0.72));
    gradient.addColorStop(1, drawingColorAt(coneColor, 1));
    context.fillStyle = gradient;
    context.strokeStyle = gradient;
    context.lineWidth = 3;
    context.lineJoin = "round";
    context.globalAlpha = 0.2;
    context.beginPath();
    context.moveTo(path[0].x, path[0].y);
    for (const pathPoint of path.slice(1)) context.lineTo(pathPoint.x, pathPoint.y);
    context.lineTo(hub.x, hub.y);
    context.closePath();
    context.fill();
    context.globalAlpha = 0.85;
    context.stroke();
    context.restore();
  }

  function chooseTool(nextTool: "draw" | "arrow" | "sotm") {
    setTool(nextTool);
  }

  function paintShootingArrow(
    context: CanvasRenderingContext2D,
    start: { x: number; y: number },
    end: { x: number; y: number },
    arrowColor: string,
  ) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const distance = Math.max(6, Math.hypot(dx, dy));
    const angle = Math.atan2(dy, dx);
    const head = Math.min(22, Math.max(5, distance * 0.14));
    context.save();
    context.globalCompositeOperation = "source-over";
    context.strokeStyle = arrowColor;
    context.fillStyle = arrowColor;
    context.lineWidth = ARROW_LINE_WIDTH;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.beginPath();
    context.moveTo(start.x, start.y);
    context.lineTo(end.x, end.y);
    context.moveTo(end.x, end.y);
    context.lineTo(
      end.x - head * Math.cos(angle - Math.PI / 6),
      end.y - head * Math.sin(angle - Math.PI / 6),
    );
    context.moveTo(end.x, end.y);
    context.lineTo(
      end.x - head * Math.cos(angle + Math.PI / 6),
      end.y - head * Math.sin(angle + Math.PI / 6),
    );
    context.stroke();

    const ballCount = Math.max(1, Math.floor(distance / 40));
    const ballRadius = Math.max(9.1, Math.min(15.6, context.lineWidth * 1.495));
    context.fillStyle = "#f6c945";
    context.strokeStyle = "#6b4f00";
    context.lineWidth = Math.max(1.5, ballRadius * 0.2);
    for (let index = 1; index <= ballCount; index++) {
      const position = index / (ballCount + 1);
      context.beginPath();
      context.arc(start.x + dx * position, start.y + dy * position, ballRadius, 0, Math.PI * 2);
      context.fill();
      context.stroke();
    }
    context.restore();
  }

  function paintShape(
    context: CanvasRenderingContext2D,
    start: { x: number; y: number },
    end: { x: number; y: number },
    commit: boolean,
  ) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const radius = Math.max(6, Math.hypot(dx, dy));
    const nextProgress = drawingProgress.current + radius / 12;

    if (tool === "arrow") {
      paintShootingArrow(context, start, end, color);
      if (commit) drawingProgress.current = nextProgress;
      return;
    }
  }

  function finishDraw(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (event.pointerId !== activePointer.current) return;
    activePointer.current = null;
    drawing.current = false;
    lastDrawPoint.current = null;
    const context = event.currentTarget.getContext("2d");
    if (currentStroke.current && context) finishStroke(context);
    const start = shapeStart.current;
    const preview = shapePreview.current;
    shapeStart.current = null;
    shapePreview.current = null;
    if (!start || !preview) return;
    if (!context) return;
    context.putImageData(preview, 0, 0);
    paintShape(context, start, point(event), true);
  }

  function cancelDraw(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (event.pointerId !== activePointer.current) return;
    activePointer.current = null;
    drawing.current = false;
    lastDrawPoint.current = null;
    shapeStart.current = null;
    const context = canvasRef.current?.getContext("2d");
    const canceledState = history.current.pop();
    if (context && canceledState) {
      context.putImageData(canceledState.image, 0, 0);
      drawingProgress.current = canceledState.progress;
    }
    currentStroke.current = null;
    shapePreview.current = null;
  }

  function undo() {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    const state = history.current.pop();
    if (context && state) {
      context.globalCompositeOperation = "source-over";
      context.putImageData(state.image, 0, 0);
      drawingProgress.current = state.progress;
    }
  }

  function clearDrawings() {
    const canvas = canvasRef.current;
    const baseCanvas = baseCanvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !baseCanvas || !context) return;
    snapshot();
    context.globalCompositeOperation = "source-over";
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(baseCanvas, 0, 0, canvas.width, canvas.height);
    drawingProgress.current = 0;
  }

  async function save() {
    const canvas = canvasRef.current;
    if (!canvas || !hasImage || !name.trim()) return;
    setSaving(true);
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Could not create image.");
      await saveLocalFieldMap({
        id: editingMap?.id ?? crypto.randomUUID(),
        name: name.trim(),
        eventName: eventName.trim(),
        notes: notes.trim(),
        image: blob,
        updatedAt: Date.now(),
      });
      await onSaved();
      setName("");
      setEventName("");
      setNotes("");
      const context = canvas.getContext("2d");
      const baseCanvas = baseCanvasRef.current;
      if (context && baseCanvas) {
        context.globalCompositeOperation = "source-over";
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(baseCanvas, 0, 0);
        history.current = [];
        drawingProgress.current = 0;
        snapshot();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div ref={editorRef} className={`map-editor ${isFullscreen ? "map-editor-fullscreen" : ""}`}>
      <div className="map-toolbar">
        <button
          type="button"
          className="fullscreen-toggle map-fullscreen-button"
          onClick={() => setIsFullscreen((value) => !value)}
          aria-label={isFullscreen ? "Exit fullscreen map" : "Open fullscreen map"}
          aria-pressed={isFullscreen}
        >
          {isFullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
          <span>{isFullscreen ? "Exit fullscreen" : "Fullscreen map"}</span>
        </button>
        <span className="toolbar-divider" />
        <button
          type="button"
          className={`map-tool-button ${tool === "draw" ? "active" : ""}`}
          onClick={() => chooseTool("draw")}
          aria-pressed={tool === "draw"}
        >
          <Pencil size={16} /> <span>Draw</span>
        </button>
        <button
          type="button"
          className={`map-tool-button ${tool === "arrow" ? "active" : ""}`}
          onClick={() => chooseTool("arrow")}
          aria-pressed={tool === "arrow"}
        >
          <ArrowRight size={19} /> <span>Arrow</span>
        </button>
        <button
          type="button"
          className={`map-tool-button ${tool === "sotm" ? "active" : ""}`}
          onClick={() => chooseTool("sotm")}
          aria-pressed={tool === "sotm"}
          title="Draw a movement path to create a shooting cone aimed at the nearest hub"
        >
          <Target size={19} /> <span>SOTM</span>
        </button>
        <div className="drawing-colors" aria-label="Brush color">
          {DRAWING_COLORS.map((option) => (
            <button
              type="button"
              key={option}
              className={color === option ? "selected" : ""}
              style={{ backgroundColor: option }}
              aria-label={`Use ${option}`}
              aria-pressed={color === option}
              onClick={() => setColor(option)}
            />
          ))}
        </div>
        <button type="button" className="map-undo-button" onClick={undo} title="Undo (Ctrl+Z)">
          <RotateCcw size={16} /> <span>Undo</span>
        </button>
        <Button
          variant="danger"
          type="button"
          className="clear-drawings-button"
          onClick={clearDrawings}
        >
          <Trash2 size={17} /> <span>Clear</span>
        </Button>
      </div>
      <div className={`canvas-shell ${hasImage ? "has-image" : ""}`}>
        <canvas
          ref={canvasRef}
          aria-label="Drawable field map"
          onPointerDown={startDraw}
          onPointerMove={draw}
          onPointerUp={finishDraw}
          onPointerCancel={cancelDraw}
          onLostPointerCapture={cancelDraw}
        />
        {!hasImage && (
          <label className="canvas-placeholder">
            <Image size={34} />
            <strong>Drop in a field map</strong>
            <span>PNG or JPG · draw routes, zones, and match notes</span>
            <input type="file" accept="image/*" onChange={(e) => loadFile(e.target.files?.[0])} />
          </label>
        )}
      </div>
      <div className="map-details">
        <TextField
          kind="map"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Map name *"
        />
        <TextField
          kind="match"
          value={eventName}
          onChange={(e) => setEventName(e.target.value)}
          placeholder="Event or match"
        />
        <TextField
          kind="note"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Notes"
        />
        <Button
          variant="primary"
          type="button"
          disabled={!hasImage || !name || saving}
          onClick={save}
        >
          {saving ? <Loader2 size={17} className="spin" /> : <Save size={17} />}
          {editingMap ? "Save changes" : "Save annotated map"}
        </Button>
      </div>
    </div>
  );
}

function FieldMaps({ user }: { user: User }) {
  const questions = useQuestions();
  const [maps, setMaps] = useState<FieldMap[]>([]);
  const [editingMap, setEditingMap] = useState<FieldMap | null>(null);
  const [canShare, setCanShare] = useState(false);
  const [publishers, setPublishers] = useState<{ email: string; created_at: number }[]>([]);
  const [publisherOptions, setPublisherOptions] = useState<G3IdAccount[]>([]);
  const [publisherUserId, setPublisherUserId] = useState("");
  const [mapMessage, setMapMessage] = useState("");
  const load = useCallback(async () => {
    const [stored, shared, permission] = await Promise.all([
      listLocalFieldMaps(),
      api<{ fieldMaps: Omit<FieldMap, "image">[] }>("/field-maps"),
      api<{ canShare: boolean }>("/field-map-permissions"),
    ]);
    setCanShare(permission.canShare);
    const localMaps = await Promise.all(
      stored.map(async (map) => ({
        id: map.id,
        name: map.name,
        eventName: map.eventName,
        notes: map.notes,
        imageUrl: URL.createObjectURL(await fieldDrawingImage(map.image)),
        image: map.image,
        updatedAt: map.updatedAt,
        shared: false,
      })),
    );
    setMaps((current) => {
      for (const map of current)
        if (map.imageUrl.startsWith("blob:")) URL.revokeObjectURL(map.imageUrl);
      return [
        ...shared.fieldMaps.map((map) => ({
          ...map,
          shared: true,
          imageUrl: `${API_URL}${map.imageUrl}`,
        })),
        ...localMaps,
      ];
    });
    if (user.isAdmin) {
      const [access, options] = await Promise.all([
        api<{ publishers: { email: string; created_at: number }[] }>("/field-map-publishers"),
        api<{ users: G3IdAccount[] }>("/field-map-publisher-options"),
      ]);
      setPublishers(access.publishers);
      setPublisherOptions(options.users);
    }
  }, [user.isAdmin]);
  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  async function remove(map: FieldMap) {
    if (!(await questions.confirm(`Delete “${map.name}”? This cannot be undone.`))) return;
    if (map.shared) await api(`/field-maps/${map.id}`, { method: "DELETE" });
    else await deleteLocalFieldMap(map.id);
    await load();
  }

  async function share(map: FieldMap) {
    if (!map.image) return;
    setMapMessage("");
    try {
      const data = new FormData();
      data.set("name", map.name);
      data.set("eventName", map.eventName);
      data.set("notes", map.notes);
      data.set(
        "image",
        new File(
          [map.image],
          `${map.name}.${map.image.type === FIELD_DRAWING_TYPE ? "json" : "png"}`,
          { type: map.image.type || "image/png" },
        ),
      );
      await api("/field-maps", { method: "POST", body: data });
      setMapMessage(`“${map.name}” is now shared with the team.`);
      await load();
    } catch (error) {
      setMapMessage(error instanceof Error ? error.message : "Could not share this map.");
    }
  }

  async function grantAccess(event: SyntheticEvent) {
    event.preventDefault();
    if (!publisherUserId) return;
    await api("/field-map-publishers", {
      method: "POST",
      body: JSON.stringify({ userId: publisherUserId }),
    });
    setPublisherUserId("");
    await load();
  }

  async function revokeAccess(email: string) {
    if (!(await questions.confirm(`Remove field-map publishing access for ${email}?`))) return;
    await api(`/field-map-publishers/${encodeURIComponent(email)}`, { method: "DELETE" });
    await load();
  }

  function edit(map: FieldMap) {
    setEditingMap(map);
    window.setTimeout(
      () => document.querySelector(".map-editor")?.scrollIntoView({ behavior: "smooth" }),
      0,
    );
  }

  return (
    <SharedPage
      title={<>Field Maps</>}
      width="wide"
      className="scouting-page-frame"
      contentClassName="page"
    >
      <MapCanvas onSaved={load} editingMap={editingMap} />
      {user.isAdmin && (
        <Card className="map-sharing-access">
          <div>
            <h2>Map sharing access</h2>
          </div>
          <form onSubmit={grantAccess}>
            <PersonPicker
              value={publisherUserId}
              people={publisherOptions
                .filter(
                  (account) => !publishers.some((publisher) => publisher.email === account.email),
                )
                .map((account) => ({
                  id: account.id,
                  displayName: account.displayName,
                  note: account.email,
                }))}
              label="Account"
              placeholder="Select an account…"
              emptyText="Everyone has access"
              onPick={setPublisherUserId}
            />
            <Button variant="primary" type="submit" disabled={!publisherUserId}>
              <Plus size={16} /> Give access
            </Button>
          </form>
          {publishers.length > 0 && (
            <div className="publisher-list">
              {publishers.map((publisher) => (
                <span key={publisher.email}>
                  {publisher.email}
                  <button
                    type="button"
                    aria-label={`Remove ${publisher.email}`}
                    onClick={() => revokeAccess(publisher.email)}
                  >
                    <X size={14} />
                  </button>
                </span>
              ))}
            </div>
          )}
        </Card>
      )}
      {mapMessage && <div className="save-status success">{mapMessage}</div>}
      <div className="section-title">
        <div>
          <h2>Saved maps</h2>
          <span>
            {maps.filter((map) => map.shared).length} shared ·{" "}
            {maps.filter((map) => !map.shared).length} on this device
          </span>
        </div>
      </div>
      {maps.length ? (
        <div className="map-grid">
          {maps.map((map) => (
            <article
              className="map-card"
              key={map.id}
              onClick={() => !map.shared && edit(map)}
              onKeyDown={(event) => {
                if (!map.shared && (event.key === "Enter" || event.key === " ")) edit(map);
              }}
            >
              <img src={map.imageUrl} alt={map.name} />
              <div>
                <span className="card-kicker">
                  {map.shared ? "Shared with team" : map.eventName || "Personal map"}
                </span>
                <h3>{map.name}</h3>
                {map.notes && <p>{map.notes}</p>}
                <footer>
                  <span>{timeAgo(map.updatedAt)}</span>
                  {!map.shared && canShare && (
                    <button
                      type="button"
                      aria-label={`Share ${map.name} with the team`}
                      title="Share with team"
                      onClick={(event) => {
                        event.stopPropagation();
                        void share(map);
                      }}
                    >
                      <Upload size={15} />
                    </button>
                  )}
                  {(!map.shared || user.isAdmin || map.createdBy === user.userId) && (
                    <Button
                      variant="danger"
                      type="button"
                      aria-label={`Delete ${map.name}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        void remove(map);
                      }}
                    >
                      <Trash2 size={15} />
                    </Button>
                  )}
                </footer>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState icon={MapIcon} title="No saved maps yet" />
      )}
    </SharedPage>
  );
}

function AutoLibrary() {
  const questions = useQuestions();
  const [autos, setAutos] = useState<AutoRoutine[]>([]);
  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState({
    name: "",
    team: "",
  });
  const [trajectory, setTrajectory] = useState<ParsedTrajectory | null>(null);
  const [routeInput, setRouteInput] = useState<"upload" | "draw">("upload");
  const [drawnRoute, setDrawnRoute] = useState<File | null>(null);
  const [trajectoryError, setTrajectoryError] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [selectedAuto, setSelectedAuto] = useState<AutoRoutine | null>(null);
  const load = useCallback(async () => {
    const data = await api<{ autos: AutoRoutine[] }>("/autos");
    setAutos(data.autos);
  }, []);
  useEffect(() => {
    load().catch(() => undefined);
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") load().catch(() => undefined);
    }, 60_000);
    const refresh = () => load().catch(() => undefined);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, [load]);

  async function submit(event: SyntheticEvent) {
    event.preventDefault();
    setSaving(true);
    setSaveMessage("");
    try {
      const data = new FormData();
      data.set("name", form.name);
      data.set("team", form.team);
      data.set("description", "");
      data.set("steps", "[]");
      if (routeInput === "draw" && !drawnRoute)
        throw new Error("Finish drawing a valid route before saving.");
      if (routeInput === "draw" && drawnRoute) data.set("image", drawnRoute);
      else if (trajectory) data.set("image", trajectoryToDrawing(trajectory));
      await api("/autos", { method: "POST", body: data });
      setForm({ name: "", team: "" });
      setTrajectory(null);
      setDrawnRoute(null);
      setTrajectoryError("");
      setFormOpen(false);
      setSaveMessage("Saved for everyone");
      await load();
      window.setTimeout(() => setSaveMessage(""), 3000);
    } catch (error) {
      setSaveMessage(error instanceof Error ? error.message : "Could not save this routine.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(id: string) {
    await api(`/autos/${id}`, { method: "DELETE" });
    await load();
  }

  const filtered = autos.filter((auto) =>
    [auto.name, auto.team, auto.description].join(" ").toLowerCase().includes(search.toLowerCase()),
  );

  async function importTrajectory(file?: File) {
    if (!file) return;
    setTrajectoryError("");
    try {
      const parsed = await parseTrajectoryFile(file);
      setTrajectory(parsed);
      setForm((current) => ({
        ...current,
        name: current.name || parsed.name,
      }));
    } catch (error) {
      setTrajectory(null);
      setTrajectoryError(error instanceof Error ? error.message : "Could not read this route.");
    }
  }

  return (
    <SharedPage
      title={<>Auto Library</>}
      width="wide"
      className="scouting-page-frame"
      contentClassName="page"
    >
      <div className="library-bar">
        <Search size={17} />
        <TextField
          typeable
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by routine or team…"
        />
        <span>{filtered.length} routines</span>
      </div>
      {saveMessage && (
        <div
          className={saveMessage === "Saved for everyone" ? "save-status success" : "save-status"}
        >
          {saveMessage}
        </div>
      )}
      {formOpen && (
        <Card className="form-panel">
          <div className="form-panel-heading">
            <div>
              <h2>Add an autonomous routine</h2>
            </div>
            <button type="button" aria-label="Close form" onClick={() => setFormOpen(false)}>
              <X size={18} />
            </button>
          </div>
          <form onSubmit={submit}>
            <label>
              Routine name *
              <TextField
                kind="routine"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="3-piece center"
              />
            </label>
            <label>
              Team number
              <TextField
                typeable
                className="team-number-input"
                inputMode="numeric"
                pattern="[0-9]+"
                title={`Enter a team number using digits only, such as ${pageTeamNumber}.`}
                value={form.team}
                onChange={(e) => setForm({ ...form, team: e.target.value })}
                onInput={clearInputError}
                onInvalid={showTeamNumberError}
                placeholder={String(pageTeamNumber)}
              />
            </label>
            <div className="wide auto-route-input">
              <span className="route-input-label">Route</span>
              <div className="route-input-tabs" role="tablist" aria-label="Route input method">
                <button
                  type="button"
                  role="tab"
                  aria-selected={routeInput === "upload"}
                  className={routeInput === "upload" ? "active" : ""}
                  onClick={() => setRouteInput("upload")}
                >
                  <Upload size={16} /> Upload
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={routeInput === "draw"}
                  className={routeInput === "draw" ? "active" : ""}
                  onClick={() => setRouteInput("draw")}
                >
                  <Pencil size={16} /> Draw an auto
                </button>
              </div>
              {routeInput === "upload" ? (
                <>
                  <label className="trajectory-upload">
                    <Upload size={17} />
                    {trajectory ? trajectory.name : "Upload trajectory"}
                    <input
                      type="file"
                      accept=".traj,.path,.json,application/json"
                      onChange={(event) => importTrajectory(event.target.files?.[0])}
                    />
                  </label>
                  {trajectory && <TrajectoryPreview trajectory={trajectory} />}
                  {trajectoryError && <span className="field-error">{trajectoryError}</span>}
                </>
              ) : (
                <AutoRouteDrawing onChange={setDrawnRoute} />
              )}
            </div>
            <div className="wide form-actions">
              <Button variant="secondary" type="button" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" disabled={saving}>
                {saving ? <Loader2 size={17} className="spin" /> : <Save size={17} />}
                {saving ? "Saving…" : "Save routine"}
              </Button>
            </div>
          </form>
        </Card>
      )}
      {filtered.length ? (
        <>
          <div className="auto-grid">
            {filtered.map((auto) => (
              <article
                className="auto-card"
                key={auto.id}
                onClick={() => setSelectedAuto(auto)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSelectedAuto(auto);
                  }
                }}
              >
                {auto.imageUrl && (
                  <img
                    className="auto-card-image"
                    src={`${API_URL}${auto.imageUrl}`}
                    alt={`${auto.name} autonomous routine`}
                  />
                )}
                <header>
                  <span className="auto-icon">
                    <TeamLogo size={24} />
                  </span>
                  <div>
                    <span>{auto.team ? `Team ${auto.team}` : "Unassigned team"}</span>
                    <h3>{auto.name}</h3>
                  </div>
                  <Button
                    variant="danger"
                    type="button"
                    aria-label={`Delete ${auto.name}`}
                    onClick={async (event) => {
                      event.stopPropagation();
                      if (
                        await questions.confirm(
                          `Delete “${auto.name}”? This removes it for everyone and cannot be undone.`,
                        )
                      ) {
                        void remove(auto.id);
                      }
                    }}
                  >
                    <Trash2 size={15} />
                  </Button>
                </header>
                {auto.description && <p>{auto.description}</p>}
                {auto.steps.length > 0 && (
                  <ol>
                    {auto.steps.map((step, index) => (
                      <li key={`${auto.id}-${step}`}>
                        <span>{index + 1}</span>
                        {step}
                      </li>
                    ))}
                  </ol>
                )}
                <footer>
                  <small>{timeAgo(auto.updatedAt)}</small>
                </footer>
              </article>
            ))}
          </div>
          {!search && (
            <div className="build-auto-row">
              <Button variant="primary" type="button" onClick={() => setFormOpen(true)}>
                <Plus size={17} /> Build an auto entry
              </Button>
            </div>
          )}
        </>
      ) : (
        <EmptyState
          icon={Monitor}
          title={search ? "No routines match" : ""}
          action={
            !search && (
              <Button variant="primary" type="button" onClick={() => setFormOpen(true)}>
                <Plus size={17} /> Build an auto entry
              </Button>
            )
          }
        />
      )}
      {selectedAuto && (
        <div
          className="auto-dialog-backdrop"
          role="presentation"
          onClick={() => setSelectedAuto(null)}
        >
          <div
            className="auto-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="selected-auto-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header>
              <div>
                <span>{selectedAuto.team ? `Team ${selectedAuto.team}` : "Unassigned team"}</span>
                <h2 id="selected-auto-title">{selectedAuto.name}</h2>
              </div>
              <button type="button" aria-label="Close auto" onClick={() => setSelectedAuto(null)}>
                <X size={20} />
              </button>
            </header>
            {selectedAuto.imageUrl && (
              <img
                src={`${API_URL}${selectedAuto.imageUrl}`}
                alt={`${selectedAuto.name} autonomous routine`}
              />
            )}
          </div>
        </div>
      )}
    </SharedPage>
  );
}

type RouteStroke = { color: string; points: { x: number; y: number }[] };

function AutoRouteDrawing({ onChange }: { onChange: (file: File | null) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fieldRef = useRef<HTMLCanvasElement | null>(null);
  const drawing = useRef(false);
  const activePointer = useRef<number | null>(null);
  const strokesRef = useRef<RouteStroke[]>([]);
  const history = useRef<RouteStroke[][]>([]);
  const [strokes, setStrokes] = useState<RouteStroke[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [fieldReady, setFieldReady] = useState(false);
  const [drawingError, setDrawingError] = useState("");
  const [color, setColor] = useState("#ff334f");

  const render = useCallback((items: RouteStroke[]) => {
    const canvas = canvasRef.current;
    const field = fieldRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    context.fillStyle = "#17191d";
    context.fillRect(0, 0, canvas.width, canvas.height);
    if (field) context.drawImage(field, 0, 0, canvas.width, canvas.height);
    for (const stroke of items) {
      if (!stroke.points.length) continue;
      context.strokeStyle = "rgba(0,0,0,.9)";
      context.lineWidth = 29;
      context.lineCap = "round";
      context.lineJoin = "round";
      context.beginPath();
      stroke.points.forEach((point, index) =>
        index ? context.lineTo(point.x, point.y) : context.moveTo(point.x, point.y),
      );
      context.stroke();
      context.strokeStyle = "rgba(255,255,255,.98)";
      context.lineWidth = 21;
      context.stroke();
      context.strokeStyle = stroke.color;
      context.lineWidth = 12;
      context.stroke();
    }
  }, []);

  const exportDrawing = useCallback(
    (items: RouteStroke[]) => {
      const canvas = canvasRef.current;
      if (!canvas || !items.length) return onChange(null);
      try {
        const drawing = createFieldDrawing(
          items.map((stroke) => ({
            tool: "route",
            color: stroke.color,
            points: stroke.points.map((p) => [p.x / canvas.width, p.y / canvas.height]),
          })),
        );
        onChange(fieldDrawingFile(drawing, "drawn-auto.json"));
        setDrawingError("");
      } catch (error) {
        onChange(null);
        setDrawingError((error as Error).message);
      }
    },
    [onChange],
  );

  useEffect(() => {
    const field = new window.Image();
    field.onload = () => {
      const base = document.createElement("canvas");
      base.width = 1400;
      base.height = 724;
      base.getContext("2d")?.drawImage(field, 0, 0, base.width, base.height);
      fieldRef.current = base;
      render(strokesRef.current);
      setFieldReady(true);
    };
    field.src = `${import.meta.env.BASE_URL}field-2026.svg`;
    return () => {
      field.onload = null;
    };
  }, [render]);

  function point(event: ReactPointerEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function start(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!fieldReady || event.button !== 0 || activePointer.current !== null) return;
    activePointer.current = event.pointerId;
    drawing.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    const next = [...strokesRef.current, { color, points: [point(event)] }];
    strokesRef.current = next;
    setStrokes(next);
    render(next);
  }

  function move(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drawing.current || event.pointerId !== activePointer.current) return;
    const current = strokesRef.current;
    const next = current.map((stroke, index) =>
      index === current.length - 1
        ? { ...stroke, points: [...stroke.points, point(event)] }
        : stroke,
    );
    strokesRef.current = next;
    setStrokes(next);
    render(next);
  }

  function finish(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!drawing.current || event.pointerId !== activePointer.current) return;
    activePointer.current = null;
    drawing.current = false;
    const current = strokesRef.current;
    if (current[current.length - 1].points.length < 2) {
      replaceStrokes(current.slice(0, -1));
      return;
    }
    remember(current.slice(0, -1));
    exportDrawing(strokesRef.current);
  }

  function cancel(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (event.pointerId !== activePointer.current) return;
    activePointer.current = null;
    drawing.current = false;
    replaceStrokes(strokesRef.current.slice(0, -1));
  }

  function remember(items: RouteStroke[]) {
    history.current.push(items);
    if (history.current.length > DRAWING_HISTORY_LIMIT) history.current.shift();
    setCanUndo(true);
  }

  function undo() {
    const previous = history.current.pop();
    if (previous) replaceStrokes(previous);
    setCanUndo(history.current.length > 0);
  }

  function clear() {
    remember(strokesRef.current);
    replaceStrokes([]);
  }

  function replaceStrokes(next: RouteStroke[]) {
    strokesRef.current = next;
    setStrokes(next);
    render(next);
    exportDrawing(next);
  }

  return (
    <div className="auto-drawing">
      {drawingError && <p className="field-error">{drawingError}</p>}
      <div className="auto-drawing-toolbar">
        <div className="drawing-colors" aria-label="Route color">
          {["#ff334f", "#36a3ff", "#35d06f", "#ffd43b"].map((option) => (
            <button
              type="button"
              key={option}
              className={color === option ? "selected" : ""}
              style={{ backgroundColor: option }}
              aria-label={`Use ${option}`}
              aria-pressed={color === option}
              onClick={() => setColor(option)}
            />
          ))}
        </div>
        <button type="button" disabled={!canUndo} onClick={undo}>
          <RotateCcw size={15} /> Undo
        </button>
        <Button variant="danger" type="button" disabled={!strokes.length} onClick={clear}>
          <Trash2 size={15} /> Clear
        </Button>
      </div>
      <canvas
        ref={canvasRef}
        width="1400"
        height="724"
        aria-label="Draw autonomous route on the 2026 field"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
      />
      <span className="field-help">
        Use separate strokes for each part of the route. Undo removes the last stroke.
      </span>
    </div>
  );
}

function TrajectoryPreview({ trajectory }: { trajectory: ParsedTrajectory }) {
  const flipY = (y: number) => 8.0692 - y;
  return (
    <div className="trajectory-preview">
      <svg
        viewBox="-0.5 -0.5 17.541 9.0692"
        role="img"
        aria-label={`${trajectory.format} route preview`}
      >
        <image
          href={`${import.meta.env.BASE_URL}field-2026.svg`}
          x="-0.5"
          y="-0.5"
          width="17.541"
          height="9.0692"
        />
        <polyline
          className="trajectory-path-outline"
          points={trajectory.points.map((point) => `${point.x},${flipY(point.y)}`).join(" ")}
        />
        <polyline
          className="trajectory-path"
          points={trajectory.points.map((point) => `${point.x},${flipY(point.y)}`).join(" ")}
        />
        <circle
          className="trajectory-start"
          cx={trajectory.points[0].x}
          cy={flipY(trajectory.points[0].y)}
          r="0.1"
        />
        <circle
          className="trajectory-end"
          cx={trajectory.points.at(-1)?.x}
          cy={flipY(trajectory.points.at(-1)?.y ?? 0)}
          r="0.1"
        />
      </svg>
      <span>
        <strong>{trajectory.format}</strong> · {trajectory.points.length} path points
      </span>
    </div>
  );
}

function RobotLibrary() {
  const questions = useQuestions();
  const [robots, setRobots] = useState<RobotTeam[]>([]);
  const [search, setSearch] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [selected, setSelected] = useState<RobotTeam | null>(null);
  const [teamName, setTeamName] = useState("");
  const [summary, setSummary] = useState("");
  const [images, setImages] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  const load = useCallback(async () => {
    const data = await api<{ robots: RobotTeam[] }>("/robots");
    setRobots(data.robots);
    setSelected((current) => data.robots.find((robot) => robot.id === current?.id) ?? current);
  }, []);

  useEffect(() => {
    load().catch(() => undefined);
  }, [load]);

  async function create(event: SyntheticEvent) {
    event.preventDefault();
    setSaving(true);
    setSaveError("");
    try {
      const data = new FormData();
      data.set("teamName", teamName);
      data.set("summary", summary);
      for (const image of images) data.append("images", image);
      await api("/robots", { method: "POST", body: data });
      setTeamName("");
      setSummary("");
      setImages([]);
      setFormOpen(false);
      await load();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save this team.");
    } finally {
      setSaving(false);
    }
  }

  async function addImages(files: FileList | null) {
    if (!selected || !files?.length) return;
    const data = new FormData();
    for (const file of Array.from(files)) data.append("images", file);
    await api(`/robots/${selected.id}/images`, { method: "POST", body: data });
    await load();
  }

  async function remove(robot: RobotTeam) {
    if (
      !(await questions.confirm(
        `Delete ${robot.teamName} and all of its robot pictures? This removes them for everyone.`,
      ))
    )
      return;
    await api(`/robots/${robot.id}`, { method: "DELETE" });
    if (selected?.id === robot.id) setSelected(null);
    await load();
  }

  const filtered = robots.filter((robot) =>
    [robot.teamName, robot.summary].join(" ").toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <SharedPage
      title={<>Robot Library</>}
      width="wide"
      className="scouting-page-frame"
      contentClassName="page robot-library-page"
    >
      <div className="library-bar">
        <Search size={17} />
        <TextField
          typeable
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by team…"
        />
        <span>{filtered.length} teams</span>
      </div>
      {formOpen && (
        <Card className="form-panel">
          <div className="form-panel-heading">
            <h2>Add a team robot</h2>
            <button type="button" aria-label="Close form" onClick={() => setFormOpen(false)}>
              <X size={18} />
            </button>
          </div>
          <form onSubmit={create}>
            {saveError && <div className="wide save-status">{saveError}</div>}
            <label className="wide">
              Team number *
              <TextField
                typeable
                required
                inputMode="numeric"
                pattern="[0-9]+"
                value={teamName}
                onChange={(event) => setTeamName(event.target.value)}
                placeholder={String(pageTeamNumber)}
              />
            </label>
            <label className="wide">
              Summary
              <TextField
                multiline
                kind="note"
                value={summary}
                onChange={(event) => setSummary(event.target.value)}
                placeholder="Drivetrain, mechanisms, notable features, and configuration"
              />
            </label>
            <label className="wide robot-image-upload">
              Robot pictures
              <span>
                {images.length ? `${images.length} selected` : "Select one or many images"}
              </span>
              <input
                type="file"
                accept="image/*"
                multiple
                onChange={(event) => setImages(Array.from(event.target.files ?? []))}
              />
            </label>
            <div className="wide form-actions">
              <Button variant="secondary" type="button" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button variant="primary" type="submit" disabled={saving}>
                {saving ? <Loader2 size={17} className="spin" /> : <Save size={17} />}
                {saving ? "Saving…" : "Save team"}
              </Button>
            </div>
          </form>
        </Card>
      )}
      {filtered.length ? (
        <>
          <div className="robot-grid">
            {filtered.map((robot) => (
              <article
                className="robot-card"
                key={robot.id}
                onClick={() => setSelected(robot)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") setSelected(robot);
                }}
              >
                {robot.images[0] ? (
                  <img src={`${API_URL}${robot.images[0].url}`} alt={`${robot.teamName} robot`} />
                ) : (
                  <div className="robot-card-placeholder">
                    <Camera size={32} />
                  </div>
                )}
                <div>
                  <h2>{robot.teamName}</h2>
                  <span>{robot.images.length} pictures</span>
                </div>
                <Button
                  variant="danger"
                  type="button"
                  aria-label={`Delete ${robot.teamName}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    void remove(robot);
                  }}
                >
                  <Trash2 size={16} />
                </Button>
              </article>
            ))}
          </div>
          {!search && (
            <div className="build-auto-row">
              <Button variant="primary" type="button" onClick={() => setFormOpen(true)}>
                <Plus size={17} /> Add a team
              </Button>
            </div>
          )}
        </>
      ) : (
        <EmptyState
          icon={Camera}
          title={search ? "No teams match" : ""}
          action={
            !search && (
              <Button variant="primary" type="button" onClick={() => setFormOpen(true)}>
                <Plus size={17} /> Add a team
              </Button>
            )
          }
        />
      )}
      {selected && (
        <div className="auto-dialog-backdrop" role="presentation" onClick={() => setSelected(null)}>
          <div
            className="robot-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="robot-team-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header>
              <div>
                <h2 id="robot-team-title">{selected.teamName}</h2>
                {selected.summary && <p>{selected.summary}</p>}
              </div>
              <button type="button" aria-label="Close team" onClick={() => setSelected(null)}>
                <X size={20} />
              </button>
            </header>
            <div className="robot-dialog-actions">
              <label className="secondary-button">
                <ImagePlus size={17} /> Add pictures
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(event) => void addImages(event.target.files)}
                />
              </label>
            </div>
            <div className="robot-photo-grid">
              {selected.images.map((image) => (
                <img
                  key={image.id}
                  src={`${API_URL}${image.url}`}
                  alt={`${selected.teamName} robot`}
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </SharedPage>
  );
}

void RobotLibrary;

export function App() {
  const names = useTeamNames();
  const location = useLocation();
  const navigate = useNavigate();
  const paths: Record<Page, string> = {
    forms: "/",
    predictions: "/predictions",
    admin: "/admin",
    analysis: "/analysis",
    service: "/service",
    autos: "/autos",
    tiers: "/tiers",
    maps: "/maps",
  };
  const page =
    (Object.keys(paths) as Page[]).find((key) => paths[key] === location.pathname) ?? "forms";
  const setPage = (next: Page) => navigate(paths[next]);
  const [analysisReportId, setAnalysisReportId] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api<User>("/me")
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
    const refresh = () =>
      api<User>("/me")
        .then(setUser)
        .catch(() => setUser(null));
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  useEffect(() => {
    if (!user) return;
    const heartbeat = () => {
      if (document.visibilityState !== "visible") return;
      api("/presence", { method: "PUT", body: JSON.stringify({ page }) }).catch(() => undefined);
    };
    heartbeat();
    const interval = window.setInterval(heartbeat, 30_000);
    document.addEventListener("visibilitychange", heartbeat);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", heartbeat);
    };
  }, [page, user]);

  if (loading) return <PageLoading />;

  // Signed out sends the page to sign in (api.ts); this is only when Scouting couldn't be reached.
  if (!user) {
    return (
      <div className="auth-screen">
        <div className="auth-mark">
          <TeamLogo size={38} />
        </div>
        <h1>Couldn't reach Scouting</h1>
        <a href={window.location.href}>Try again</a>
      </div>
    );
  }

  const adminNav = [
    { id: "forms" as const, label: "Scouting Forms" },
    {
      id: "predictions" as const,
      label: user.engagement.predictionsEnabled ? "Match Predictions" : "Scouting Points",
    },
    { id: "analysis" as const, label: "Analysis" },
    { id: "service" as const, label: "Service Tickets" },
    { id: "autos" as const, label: "Auto Library" },
    { id: "tiers" as const, label: "Tier Lists" },
    { id: "maps" as const, label: "Field Maps" },
    { id: "admin" as const, label: "Admin" },
  ];
  const navItems = user.isAdmin
    ? adminNav
    : [
        { id: "forms" as const, label: "Scouting Forms" },
        {
          id: "predictions" as const,
          label: user.engagement.predictionsEnabled ? "Match Predictions" : "Scouting Points",
        },
        { id: "analysis" as const, label: "Analysis" },
        ...(user.isHelper ? [{ id: "service" as const, label: "Service Tickets" }] : []),
      ];

  const nav = navItems.filter((item) => item.id !== "predictions" || user.engagement.enabled);
  if (
    !nav.some((item) => item.id === page) ||
    (location.pathname !== paths[page] && location.pathname !== "/forms")
  )
    return <Navigate to="/" replace />;
  if (location.pathname === "/forms") return <Navigate to="/" replace />;
  const visiblePage = page;
  return (
    <div className="app-shell flex flex-1 flex-col bg-page">
      <AppNavBar
        title={names.wordmark("Scouting")}
        version={versionLabel("Scouting")}
        icon={`${import.meta.env.BASE_URL}favicon.svg`}
        homeHref="/"
        link={linkWith(Link)}
        items={nav.map(({ id, label }) => ({
          key: id,
          label,
          href: paths[id],
          group: ["autos", "tiers", "maps"].includes(id) ? "Libraries" : undefined,
          active: visiblePage === id,
        }))}
      />
      <div className="scouting-content flex flex-1 flex-col">
        <AnnouncementBanner />
        {visiblePage === "forms" && (
          <ScoutingForms
            isAdmin={user.isAdmin}
            canManageServiceCrew={user.isAdmin || user.isHelper}
            userId={user.userId}
          />
        )}
        {visiblePage === "predictions" && (
          <MatchPredictions predictionsEnabled={user.engagement.predictionsEnabled} />
        )}
        {visiblePage === "admin" && user.isAdmin && (
          <ScoutingAdminPage
            isG3IdAdmin={user.isG3IdAdmin}
            engagement={
              user.isG3IdAdmin ? (
                <EngagementSettingsPanel
                  settings={user.engagement}
                  onSaved={(engagement) => setUser({ ...user, engagement })}
                />
              ) : undefined
            }
            onOpenSubmission={(submissionId) => {
              setAnalysisReportId(submissionId);
              setPage("analysis");
            }}
          />
        )}
        {visiblePage === "tiers" && <TierLists />}
        {visiblePage === "maps" && <FieldMaps user={user} />}
        {visiblePage === "autos" && <AutoLibrary />}
        {visiblePage === "analysis" && (
          <Analysis initialReportId={analysisReportId} canManageReports={user.isAdmin} />
        )}
        {visiblePage === "service" && (user.isAdmin || user.isHelper) && <Operations />}
      </div>
    </div>
  );
}
