import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@repo/ui/dialog";
import { Input } from "@repo/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@repo/ui/tooltip";
import { Loader2, Moon, Search, Sun, Type } from "lucide-react";
import {
  forwardRef,
  type HTMLAttributes,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { VirtuosoGrid } from "react-virtuoso";
import {
  addRecentLogo,
  getRecentLogos,
  type RecentLogo,
} from "@/lib/recently-used";
import type { InsertImageArgs } from "@/lib/scene-insert";
import {
  dialogClose as playDialogClose,
  dialogOpen as playDialogOpen,
  select as playSelect,
} from "@/lib/sounds";
import {
  fetchAllLogos,
  parseSvgDimensions,
  type SvglLogo,
  searchLogos,
  type ThemeOptions,
} from "@/lib/svgl";

/** Longest side (canvas units) for an inserted logo icon. */
const ICON_MAX_SIDE = 128;
/** Longest side for an inserted wordmark (wider aspect, more room). */
const WORDMARK_MAX_SIDE = 240;

interface LogoPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Current editor theme — picks the default light/dark variant on insert. */
  theme?: "light" | "dark";
  /**
   * Insert the chosen logo as an image into the current Excalidraw scene.
   * Wired by ProjectEditor to `insertImageIntoScene`. Returns true on success.
   */
  onInsertImage: (args: InsertImageArgs) => boolean;
}

interface DisplayLogo {
  id: number;
  title: string;
  resolvedRoute: string;
  variantKey: string;
  variant?: "light" | "dark";
  kind: "icon" | "wordmark";
  originalRoute: string | ThemeOptions;
}

const LogoGridList = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ children, style, ...props }, ref) => (
    <div
      ref={ref}
      style={style}
      {...props}
      className="grid grid-cols-6 gap-2 p-2"
    >
      {children}
    </div>
  )
);
LogoGridList.displayName = "LogoGridList";

const LogoGridItem = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(
  ({ children, ...props }, ref) => (
    <div ref={ref} {...props}>
      {children}
    </div>
  )
);
LogoGridItem.displayName = "LogoGridItem";

const logoGridComponents = { List: LogoGridList, Item: LogoGridItem };

function flattenLogoAsset(
  id: number,
  title: string,
  route: string | ThemeOptions | undefined,
  kind: DisplayLogo["kind"],
  keyPrefix: string
): DisplayLogo[] {
  if (!route) {
    return [];
  }

  if (typeof route === "string") {
    return [
      {
        id,
        title,
        resolvedRoute: route,
        variantKey: `${keyPrefix}-${kind}`,
        kind,
        originalRoute: route,
      },
    ];
  }

  return [
    {
      id,
      title,
      resolvedRoute: route.light,
      variantKey: `${keyPrefix}-${kind}-light`,
      variant: "light" as const,
      kind,
      originalRoute: route,
    },
    {
      id,
      title,
      resolvedRoute: route.dark,
      variantKey: `${keyPrefix}-${kind}-dark`,
      variant: "dark" as const,
      kind,
      originalRoute: route,
    },
  ];
}

function flattenLogos(logos: SvglLogo[]): DisplayLogo[] {
  return logos.flatMap((logo): DisplayLogo[] => [
    ...flattenLogoAsset(logo.id, logo.title, logo.route, "icon", `${logo.id}`),
    ...flattenLogoAsset(
      logo.id,
      logo.title,
      logo.wordmark,
      "wordmark",
      `${logo.id}`
    ),
  ]);
}

function flattenRecentLogos(logos: RecentLogo[]): DisplayLogo[] {
  return logos.flatMap((logo): DisplayLogo[] =>
    flattenLogoAsset(
      logo.id,
      logo.title,
      logo.route,
      logo.kind ?? "icon",
      `recent-${logo.id}`
    )
  );
}

function loadImageDimensions(
  src: string
): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () =>
      resolve({
        width: img.naturalWidth || ICON_MAX_SIDE,
        height: img.naturalHeight || ICON_MAX_SIDE,
      });
    img.onerror = () =>
      resolve({ width: ICON_MAX_SIDE, height: ICON_MAX_SIDE });
    img.src = src;
  });
}

/**
 * Resolve the concrete asset URL for an entry, honoring the editor theme.
 *
 * - If the entry already pins a variant (the user clicked the Light/Dark
 *   button), use its `resolvedRoute` verbatim.
 * - Otherwise, if the underlying asset is themed (`ThemeOptions`), pick the
 *   variant matching the current theme.
 * - Else fall back to the single default route.
 */
function resolveRouteForTheme(
  entry: DisplayLogo,
  theme: "light" | "dark" | undefined
): string {
  if (entry.variant) {
    return entry.resolvedRoute;
  }
  const original = entry.originalRoute;
  if (typeof original === "string") {
    return original;
  }
  return theme === "dark" ? original.dark : original.light;
}

/** Fetch a raster asset and convert it to a base64 data URL via FileReader. */
function fetchRasterAsDataUrl(url: string): Promise<string> {
  return fetch(url)
    .then((res) => {
      if (!res.ok) {
        throw new Error(`Failed to fetch logo: ${res.status}`);
      }
      return res.blob();
    })
    .then(
      (blob) =>
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(reader.result as string);
          reader.onerror = () => reject(new Error("Failed to read logo blob"));
          reader.readAsDataURL(blob);
        })
    );
}

export function LogoPicker({
  open,
  onOpenChange,
  theme,
  onInsertImage,
}: LogoPickerProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [allLogos, setAllLogos] = useState<SvglLogo[]>([]);
  const [searchResults, setSearchResults] = useState<SvglLogo[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [searching, setSearching] = useState(false);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [recentLogos, setRecentLogos] = useState<RecentLogo[]>([]);
  const searchTimeout = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (!open) {
      return;
    }
    setRecentLogos(getRecentLogos());
    if (allLogos.length > 0) {
      return;
    }
    setLoading(true);
    fetchAllLogos()
      .then(setAllLogos)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [open, allLogos.length]);

  useEffect(() => {
    clearTimeout(searchTimeout.current);
    if (!searchTerm.trim()) {
      setSearchResults(null);
      return;
    }
    searchTimeout.current = setTimeout(async () => {
      setSearching(true);
      try {
        const results = await searchLogos(searchTerm.trim());
        setSearchResults(results);
      } catch {
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    }, 300);
  }, [searchTerm]);

  const handleSelect = useCallback(
    async (entry: DisplayLogo) => {
      playSelect();
      setLoadingKey(entry.variantKey);
      try {
        // The variant buttons already pin a concrete light/dark route. For
        // entries without an explicit variant (a plain string route) we honor
        // the editor theme when the underlying asset is themed, else fall back
        // to the single default route the asset exposes.
        const url = resolveRouteForTheme(entry, theme);
        const isSvg = url.toLowerCase().endsWith(".svg");
        const maxSide =
          entry.kind === "wordmark" ? WORDMARK_MAX_SIDE : ICON_MAX_SIDE;

        let dataURL: string;
        let mimeType: InsertImageArgs["mimeType"];
        let width: number;
        let height: number;

        if (isSvg) {
          // Fetch the SVG markup and encode it as a utf8 data URL (same shape
          // the icon picker uses), preserving aspect ratio from the SVG's
          // intrinsic width/height or viewBox.
          const res = await fetch(url);
          if (!res.ok) {
            throw new Error(`Failed to fetch logo SVG: ${res.status}`);
          }
          const svgString = await res.text();
          const { width: svgWidth, height: svgHeight } =
            parseSvgDimensions(svgString);
          const scale = maxSide / Math.max(svgWidth, svgHeight);
          width = svgWidth * scale;
          height = svgHeight * scale;
          mimeType = "image/svg+xml";
          dataURL = `data:image/svg+xml;utf8,${encodeURIComponent(svgString)}`;
        } else {
          // Raster fallback (rare for SVGL): embed the PNG/JPEG as a data URL
          // and read its natural dimensions, scaled to the same max side.
          dataURL = await fetchRasterAsDataUrl(url);
          const natural = await loadImageDimensions(dataURL);
          const scale = maxSide / Math.max(natural.width, natural.height);
          width = natural.width * scale;
          height = natural.height * scale;
          mimeType = dataURL.startsWith("data:image/")
            ? (dataURL.slice(5, dataURL.indexOf(";")) as typeof mimeType)
            : "image/png";
        }

        const inserted = onInsertImage({ dataURL, mimeType, width, height });
        if (!inserted) {
          return;
        }

        addRecentLogo({
          id: entry.id,
          title: entry.title,
          kind: entry.kind,
          route: entry.originalRoute,
        });
        setRecentLogos(getRecentLogos());
        onOpenChange(false);
      } catch (e) {
        console.error("Failed to load logo", e);
      } finally {
        setLoadingKey(null);
      }
    },
    [onInsertImage, onOpenChange, theme]
  );

  const renderLogoButton = (entry: DisplayLogo) => {
    const isLoading = loadingKey === entry.variantKey;
    const details = [
      entry.kind === "wordmark" ? "Wordmark" : null,
      entry.variant === "light" ? "Light" : null,
      entry.variant === "dark" ? "Dark" : null,
    ].filter(Boolean);
    const tooltipLabel =
      details.length > 0
        ? `${entry.title} (${details.join(", ")})`
        : entry.title;

    return (
      <Tooltip key={entry.variantKey}>
        <TooltipTrigger asChild>
          <button
            aria-label={tooltipLabel}
            className="relative flex h-14 w-full items-center justify-center rounded border border-transparent p-2 transition-colors hover:border-border hover:bg-muted disabled:opacity-50"
            disabled={loadingKey !== null}
            onClick={() => handleSelect(entry)}
            type="button"
          >
            {isLoading ? (
              <Loader2 className="size-7 animate-spin" />
            ) : (
              <>
                {/* biome-ignore lint/performance/noImgElement: The desktop Vite app previews remote SVGL assets directly. */}
                <img
                  alt={tooltipLabel}
                  className="max-h-9 max-w-full object-contain"
                  height={36}
                  loading="lazy"
                  src={entry.resolvedRoute}
                  width={144}
                />
                {entry.kind === "wordmark" && (
                  <span className="absolute bottom-0.5 left-0.5 text-muted-foreground">
                    <Type className="size-2.5" />
                  </span>
                )}
                {entry.variant && (
                  <span className="absolute right-0.5 bottom-0.5 text-muted-foreground">
                    {entry.variant === "light" ? (
                      <Sun className="size-2.5" />
                    ) : (
                      <Moon className="size-2.5" />
                    )}
                  </span>
                )}
              </>
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <p>{tooltipLabel}</p>
        </TooltipContent>
      </Tooltip>
    );
  };

  const rawDisplayList = searchResults ?? allLogos;
  const displayList = useMemo(
    () => flattenLogos(rawDisplayList),
    [rawDisplayList]
  );
  const flatRecentLogos = useMemo(
    () => flattenRecentLogos(recentLogos),
    [recentLogos]
  );

  const logoListContent = (() => {
    if (loading || searching) {
      return (
        <div className="flex h-full items-center justify-center">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
        </div>
      );
    }

    if (displayList.length === 0) {
      return (
        <div className="flex h-full items-center justify-center text-muted-foreground">
          {searchTerm ? "No logos found" : "No logos available"}
        </div>
      );
    }

    return (
      <VirtuosoGrid
        components={logoGridComponents}
        itemContent={(index) => renderLogoButton(displayList[index])}
        overscan={200}
        style={{ height: "100%", width: "100%" }}
        totalCount={displayList.length}
      />
    );
  })();

  return (
    <Dialog
      onOpenChange={(isOpen) => {
        isOpen ? playDialogOpen() : playDialogClose();
        onOpenChange(isOpen);
      }}
      open={open}
    >
      <DialogContent className="flex h-[80vh] max-w-5xl flex-col gap-3">
        <DialogHeader>
          <DialogTitle>Logo Picker</DialogTitle>
        </DialogHeader>

        {flatRecentLogos.length > 0 && (
          <div>
            <p className="mb-1 text-muted-foreground text-xs">Recently Used</p>
            <div className="grid grid-cols-6 gap-2">
              {flatRecentLogos.map(renderLogoButton)}
            </div>
          </div>
        )}

        <div className="flex items-center space-x-2">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <Input
            className="flex-1"
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search logos..."
            value={searchTerm}
          />
        </div>

        <div className="min-h-0 flex-1">{logoListContent}</div>
      </DialogContent>
    </Dialog>
  );
}
