import { useEffect, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { ArrowUpCircle, Check, CircleCheck, CircleX, Download, ExternalLink, FileText, Folder, Mic2, Play, Plus, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import { useStore } from "../store";
import { botonFila, ocupadoStyle } from "../lib/styles";
import DuplicateGroups from "./DuplicateGroups";
import SelectorDePantalla from "./SelectorDePantalla";
import TamanoDeLaInterfaz from "./TamanoDeLaInterfaz";
import { getDbInfo, isMacOS, openCreditProfile, type CopiaAutomatica, type DbInfo } from "../lib/api";
import { backend } from "../lib/backend";
import { faltantesPorCarpetaDe, metaDeCarpeta } from "../lib/carpetas";
import type { PestanaConfig, ThemeMode } from "../lib/types";
import { Logotipo } from "./Logo";
import { bloquesDeNotas, fechaDeVersion, type Trozo } from "../lib/notasDeVersion";
import { MUESTRAS, type Muestra } from "../lib/pruebaDeFormatos";

// El rediseño pone cada cosa en su tarjeta en vez de encadenar secciones con
// títulos sueltos y 30 px de aire entre ellas. Con la interfaz en «Grande» ya
// no entraba entera, así que las tarjetas van repartidas en pestañas: cada una
// se mira de una sentada, sin tener que recorrer la página.
const tarjeta: CSSProperties = {
  border: "1px solid var(--border)",
  borderRadius: 10,
  background: "var(--surface)",
  padding: "13px 14px",
  marginBottom: 12,
};
const h2Style: CSSProperties = { fontSize: "12.5px", fontWeight: 600, margin: "0 0 2px" };
const pStyle: CSSProperties = { fontSize: 11, color: "var(--text-2)", margin: 0, lineHeight: 1.55 };

/** Bytes → human-readable size. */
function formatSize(bytes: number): string {
  if (bytes >= 1_048_576) return (bytes / 1_048_576).toFixed(1) + " MB";
  if (bytes >= 1024) return Math.round(bytes / 1024) + " KB";
  return bytes + " B";
}

/** Por qué se guardó una copia automática, dicho como en la lista. */
const MOTIVO_DE_COPIA: Record<CopiaAutomatica["motivo"], string> = {
  "quitar-carpeta": "antes de quitar una carpeta",
  restaurar: "antes de restaurar un respaldo",
  fusionar: "antes de fusionar duplicados",
  "descartar-formatos": "antes de quitar pistas en formatos descartados",
};

function formatScan(iso: string | undefined): string {
  return formatFecha(iso, "aún sin escanear");
}

/** RFC3339 → "hoy a las HH:MM" / "ayer…" / "DD/MM/YYYY HH:MM", or `vacio`. */
function formatFecha(iso: string | null | undefined, vacio: string): string {
  if (!iso) return vacio;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return vacio;
  const now = new Date();
  const hhmm = d.toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" });
  const sameDay = d.toDateString() === now.toDateString();
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (sameDay) return `hoy a las ${hhmm}`;
  if (d.toDateString() === yest.toDateString()) return `ayer a las ${hhmm}`;
  return d.toLocaleDateString("es") + " " + hhmm;
}

const LIGHT_P = { bg: "#f7f8fa", side: "#eef0f4", border: "#e1e5ea", primary: "#3a4d8f", muted: "#cbd1da" };
const DARK_P = { bg: "#14171c", side: "#0f1216", border: "#2c313a", primary: "#8ba1e6", muted: "#3e4552" };

function MiniPreview({ p, half }: { p: typeof LIGHT_P; half?: boolean }) {
  return (
    <div style={{ flex: 1, background: p.bg, display: "flex", overflow: "hidden", height: "100%" }}>
      {!half && <div style={{ width: 22, background: p.side, borderRight: `1px solid ${p.border}` }} />}
      <div style={{ flex: 1, padding: 7 }}>
        <div style={{ width: "62%", height: 6, borderRadius: 3, background: p.primary, marginBottom: 5 }} />
        <div style={{ width: "88%", height: 5, borderRadius: 3, background: p.muted }} />
      </div>
    </div>
  );
}

function ThemeCard({ value, label }: { value: ThemeMode; label: string }) {
  const themeMode = useStore((s) => s.themeMode);
  const setThemeMode = useStore((s) => s.setThemeMode);
  const active = themeMode === value;
  return (
    <button
      onClick={() => setThemeMode(value)}
      style={{ flex: 1, padding: 0, borderRadius: 9, overflow: "hidden", textAlign: "left", transition: "all .14s", cursor: "pointer", border: `1px solid ${active ? "var(--primary)" : "var(--border-2)"}`, background: active ? "var(--primary-soft)" : "var(--surface-2)", color: "var(--text)" }}
    >
      <div style={{ width: "100%", height: 52, borderBottom: "1px solid var(--border)", overflow: "hidden", display: "flex" }}>
        {value === "light" && <MiniPreview p={LIGHT_P} />}
        {value === "dark" && <MiniPreview p={DARK_P} />}
        {value === "system" && (
          <>
            <MiniPreview p={LIGHT_P} half />
            <MiniPreview p={DARK_P} half />
          </>
        )}
      </div>
      <span style={{ display: "block", padding: "6px 8px", fontSize: "11.5px", fontWeight: 600 }}>{label}</span>
    </button>
  );
}

const PEOPLE = [
  { initials: "JS", name: "Johan Sierra Linares", role: "Desarrollo y diseño", github: "xlCyanz" },
  { initials: "EL", name: "Eliezer Lorenzo", role: "Desarrollo", github: "elorenzog" },
];

const PESTANAS: { id: PestanaConfig; nombre: string }[] = [
  { id: "general", nombre: "General" },
  { id: "biblioteca", nombre: "Biblioteca" },
  { id: "cantantes", nombre: "Cantantes" },
  { id: "proyeccion", nombre: "Proyección" },
  { id: "copias", nombre: "Copias de seguridad" },
  { id: "acerca", nombre: "Acerca de" },
];

/**
 * La fila de pestañas. Se queda arriba al bajar por una pestaña larga, y se
 * maneja con el teclado como cualquier otra: flechas, Inicio y Fin.
 */
function Pestanas({ actual, onCambiar }: { actual: PestanaConfig; onCambiar: (p: PestanaConfig) => void }) {
  // El mismo aviso que en la barra lateral, en la pestaña donde se instala.
  const hayVersionNueva = useStore((s) => s.update?.estado === "disponible" && s.updateState !== "downloading");
  const ir = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = PESTANAS.findIndex((p) => p.id === actual);
    const destino =
      e.key === "ArrowRight" ? (i + 1) % PESTANAS.length
      : e.key === "ArrowLeft" ? (i - 1 + PESTANAS.length) % PESTANAS.length
      : e.key === "Home" ? 0
      : e.key === "End" ? PESTANAS.length - 1
      : null;
    if (destino === null) return;
    // Las flechas a secas pasan de canción (`lib/shortcuts.ts`): aquí mueven
    // de pestaña y nada más.
    e.preventDefault();
    e.stopPropagation();
    const id = PESTANAS[destino].id;
    onCambiar(id);
    document.getElementById(`config-tab-${id}`)?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label="Secciones de Configuración"
      onKeyDown={ir}
      style={{ position: "sticky", top: 0, zIndex: 1, display: "flex", gap: 2, padding: "12px 0 0", marginBottom: 14, background: "var(--bg)", boxShadow: "inset 0 -1px 0 var(--border)", overflowX: "auto", overflowY: "hidden" }}
    >
      {PESTANAS.map((p) => {
        const activa = p.id === actual;
        return (
          <button
            key={p.id}
            id={`config-tab-${p.id}`}
            role="tab"
            aria-selected={activa}
            aria-controls={`config-panel-${p.id}`}
            tabIndex={activa ? 0 : -1}
            onClick={() => onCambiar(p.id)}
            className={activa ? undefined : "hb-s2"}
            style={{ flex: "0 0 auto", padding: "8px 12px 9px", borderRadius: "7px 7px 0 0", fontSize: "12.5px", fontWeight: activa ? 600 : 500, whiteSpace: "nowrap", cursor: "pointer", color: activa ? "var(--text)" : "var(--text-2)", background: "transparent", borderBottom: `2px solid ${activa ? "var(--primary)" : "transparent"}` }}
          >
            {p.nombre}
            {p.id === "acerca" && hayVersionNueva && (
              <span aria-hidden style={{ display: "inline-block", width: 7, height: 7, borderRadius: "50%", background: "var(--primary)", marginLeft: 6, verticalAlign: "middle" }} />
            )}
            {p.id === "acerca" && hayVersionNueva && <span className="solo-lector">, hay una versión nueva</span>}
          </button>
        );
      })}
    </div>
  );
}

export default function ConfigView() {
  const pestana = useStore((s) => s.pestanaConfig);
  const setPestana = useStore((s) => s.setPestanaConfig);
  // Cada pestaña empieza por arriba: si no, al cambiar desde lo hondo de una
  // larga se cae en mitad de la otra.
  useEffect(() => {
    document.querySelector("main")?.scrollTo({ top: 0 });
  }, [pestana]);
  const folders = useStore((s) => s.folders);
  const totalTracks = useStore((s) => s.tracks.length);
  const tracks = useStore((s) => s.tracks);
  const openAddFolder = useStore((s) => s.openAddFolder);
  const scanning = useStore((s) => s.scanning);
  const rescanFolder = useStore((s) => s.rescanFolder);
  const relocateFolder = useStore((s) => s.relocateFolder);
  const removeFolder = useStore((s) => s.removeFolder);
  const restore = useStore((s) => s.restore);
  const backup = useStore((s) => s.backup);
  const copiaDeEstaSesion = useStore((s) => s.ultimaCopia);
  const mostrarRegistro = useStore((s) => s.mostrarRegistro);

  const [dbInfo, setDbInfo] = useState<DbInfo | null>(null);
  useEffect(() => {
    void getDbInfo().then(setDbInfo);
  }, [folders.length, totalTracks]);

  // Se vuelven a leer cada vez que cambia el catálogo: quitar una carpeta,
  // fusionar o restaurar lo cambian, y cada una acaba de dejar una copia.
  const [copiasAuto, setCopiasAuto] = useState<CopiaAutomatica[]>([]);
  useEffect(() => {
    backend()
      .listAutoBackups()
      .then(setCopiasAuto)
      .catch((err) => console.error("list_auto_backups failed", err));
  }, [folders, tracks]);

  const faltantesPorCarpeta = faltantesPorCarpetaDe(tracks, folders);

  const lastScan = folders
    .map((f) => f.lastScan)
    .filter((x): x is string => !!x)
    .sort()
    .pop();

  return (
    <div style={{ maxWidth: 760, margin: "0 auto", padding: "0 18px 24px" }}>
      <Pestanas actual={pestana} onCambiar={setPestana} />

      <div role="tabpanel" id={`config-panel-${pestana}`} aria-labelledby={`config-tab-${pestana}`} tabIndex={0} style={{ outline: "none" }}>
        {pestana === "general" && (
          <>
              <div style={tarjeta}>
                <h2 style={h2Style}>Apariencia</h2>
                <p style={{ ...pStyle, marginBottom: 10 }}>El oscuro está pensado para un templo con las luces bajas.</p>
                <div style={{ display: "flex", gap: 9 }}>
                  <ThemeCard value="light" label="Claro" />
                  <ThemeCard value="dark" label="Oscuro" />
                  <ThemeCard value="system" label="Seguir al sistema" />
                </div>
              </div>

            <TamanoDeLaInterfaz />
            <AbrirConElSistema />
          </>
        )}

        {pestana === "biblioteca" && (
          <>
              <div style={tarjeta}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 10 }}>
                  <h2 style={{ ...h2Style, margin: 0, flex: "0 0 auto" }}>Carpetas indexadas</h2>
                  <p style={{ ...pStyle, minWidth: 0 }}>Cantoral las lee; los archivos no se tocan.</p>
                  <div style={{ flex: 1 }} />
                  <button onClick={openAddFolder} disabled={scanning} title={scanning ? "Hay un escaneo en curso" : undefined} className="hb-s2" style={{ ...botonFila, height: 26, display: "flex", alignItems: "center", gap: 6, fontSize: "11.5px", fontWeight: 600, ...ocupadoStyle(scanning) }}>
                    <Plus size={13} strokeWidth={2.2} />Añadir carpeta…
                  </button>
                </div>
                {folders.length === 0 && (
                  <p style={{ ...pStyle, paddingTop: 9, borderTop: "1px solid var(--border)" }}>
                    Todavía no hay ninguna. Señala la carpeta donde está la música y Cantoral la lee de ahí.
                  </p>
                )}
                {folders.map((f) => (
                  <div key={f.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 0", borderTop: "1px solid var(--border)" }}>
                    <Folder size={15} color="var(--text-3)" style={{ flex: "0 0 auto" }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div title={f.ruta} style={{ fontSize: 12, fontFamily: "ui-monospace,Menlo,monospace", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{f.ruta}</div>
                      <div style={{ fontSize: "10.5px", color: "var(--text-3)" }}>{metaDeCarpeta(f, faltantesPorCarpeta[f.id] ?? 0, formatScan(f.lastScan))}</div>
                    </div>
                    {/* Con su nombre y no un icono: «reapuntar» no tiene dibujo que se
                        entienda solo, y equivocarse de botón aquí quita una carpeta. */}
                    <button onClick={() => rescanFolder(f.id)} disabled={scanning} title={scanning ? "Hay un escaneo en curso" : undefined} className="hb-s2" style={{ ...botonFila, ...ocupadoStyle(scanning) }}>
                      Reescanear
                    </button>
                    <button onClick={() => relocateFolder(f.id)} disabled={scanning} title={scanning ? "Hay un escaneo en curso" : "La carpeta cambió de sitio: apuntarla al nuevo sin perder lo que lleven sus pistas"} className="hb-s2" style={{ ...botonFila, ...ocupadoStyle(scanning) }}>
                      Reapuntar…
                    </button>
                    <button onClick={() => removeFolder(f.id)} disabled={scanning} title={scanning ? "Hay un escaneo en curso" : undefined} className="hb-danger" style={{ ...botonFila, color: "var(--danger)", ...ocupadoStyle(scanning) }}>
                      Quitar…
                    </button>
                  </div>
                ))}
                {folders.length > 0 && (
                  <div style={{ paddingTop: 9, borderTop: "1px solid var(--border)", fontSize: "10.5px", color: "var(--text-3)" }}>
                    Última actualización: {formatScan(lastScan)} · {totalTracks} pistas en total
                  </div>
                )}
              </div>

            <PruebaDeFormatos />
            <DuplicateGroups />
          </>
        )}

        {pestana === "cantantes" && <SingerManagement />}

        {pestana === "proyeccion" && <AjustesDeProyeccion />}

        {pestana === "copias" && (
          <>
              <div style={tarjeta}>
                <h2 style={h2Style}>Base de datos</h2>
                <p style={{ ...pStyle, marginBottom: 10 }}>
                  Tu catálogo y tus listas viven en un solo archivo.{" "}
                  {dbInfo ? (
                    <span title={dbInfo.path} style={{ fontFamily: "ui-monospace,Menlo,monospace", fontSize: "10.5px", color: "var(--text-3)" }}>
                      {dbInfo.path} · {formatSize(dbInfo.size)}
                    </span>
                  ) : (
                    "Haz copias periódicas."
                  )}
                </p>
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={backup} className="hb-s2" style={{ ...botonFila, height: 28, padding: "0 12px", borderRadius: 7, fontSize: 12, fontWeight: 600, display: "flex", alignItems: "center", gap: 7 }}>
                    <Download size={13} />Crear copia de seguridad
                  </button>
                  <button onClick={() => restore()} disabled={scanning} title={scanning ? "Hay un escaneo en curso" : undefined} className="hb-s2" style={{ ...botonFila, height: 28, padding: "0 12px", borderRadius: 7, fontSize: 12, ...ocupadoStyle(scanning) }}>
                    Restaurar una copia…
                  </button>
                </div>
                {/* Lo que un PC compartido necesita saber antes de fiarse: si hay copia
                    y de cuándo. Solo cuenta la que llegó a escribirse (#128). */}
                {dbInfo && (
                  <p style={{ ...pStyle, marginTop: 8, fontSize: "10.5px", color: "var(--text-3)" }}>
                    Última copia: {formatFecha(copiaDeEstaSesion ?? dbInfo.ultimaCopia, "todavía ninguna")}
                  </p>
                )}

                {/* El «deshacer» de quitar, restaurar y fusionar (#143): restaurar una
                    de estas pasa por la misma confirmación con números de siempre. */}
                <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid var(--border)" }}>
                  <h3 style={{ ...h2Style, fontSize: 12 }}>Copias automáticas</h3>
                  <p style={{ ...pStyle, marginBottom: copiasAuto.length ? 6 : 0 }}>
                    Cantoral guarda una antes de quitar una carpeta, restaurar un respaldo, fusionar duplicados o quitar
            pistas en formatos que este equipo no reproduce, y conserva las
                    últimas cinco. Están en este mismo disco: no sustituyen una copia en otro equipo o en una memoria USB.
                    {copiasAuto.length === 0 && " Todavía no hay ninguna."}
                  </p>
                  {copiasAuto.map((c) => (
                    <div key={c.ruta} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 0", borderTop: "1px solid var(--border)" }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 12 }}>
                          {formatFecha(c.fecha, c.fecha)}, {MOTIVO_DE_COPIA[c.motivo] ?? c.motivo}
                        </div>
                        <div title={c.ruta} style={{ fontSize: "10.5px", color: "var(--text-3)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {formatSize(c.tamano)}
                        </div>
                      </div>
                      <button onClick={() => restore(c.ruta)} disabled={scanning} title={scanning ? "Hay un escaneo en curso" : undefined} className="hb-s2" style={{ ...botonFila, ...ocupadoStyle(scanning) }}>
                        Restaurar…
                      </button>
                    </div>
                  ))}
                </div>
              </div>

          </>
        )}

        {pestana === "acerca" && (
          <>
            <Actualizaciones />

              {/* Para cuando algo falla en una PC que quien arregla no tiene delante:
                  el archivo se manda tal cual, sin buscar la carpeta a mano. */}
              <div style={tarjeta}>
                <h2 style={h2Style}>Diagnóstico</h2>
                <p style={{ ...pStyle, marginBottom: 10 }}>
                  Cantoral anota lo que hace en un registro. Si algo falla, envía ese archivo a quien te ayuda con la app.
                </p>
                <button onClick={mostrarRegistro} className="hb-s2" style={{ ...botonFila, height: 28, padding: "0 12px", borderRadius: 7, fontSize: 12, fontWeight: 600, display: "flex", alignItems: "center", gap: 7 }}>
                  <FileText size={13} />Mostrar el registro
                </button>
              </div>

              <div style={tarjeta}>
                <h2 style={h2Style}>Créditos</h2>
                <p style={{ ...pStyle, marginBottom: 10 }}>Quienes hacen posible Cantoral.</p>
                {PEOPLE.map((p, i) => (
                  <div key={p.name} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderTop: i ? "1px solid var(--border)" : undefined }}>
                    <div style={{ width: 28, height: 28, borderRadius: "50%", background: "var(--brand-grad)", display: "grid", placeItems: "center", flex: "0 0 auto", color: "#fff", fontSize: 11, fontWeight: 700 }}>{p.initials}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 12, fontWeight: 600 }}>{p.name}</div>
                      <div style={{ fontSize: "10.5px", color: "var(--text-3)" }}>{p.role}</div>
                    </div>
                    {/* Un botón y no un `<a href>`: la ventana no abre enlaces por su
                        cuenta (#142); el perfil lo abre el núcleo, que solo conoce
                        estos dos. */}
                    <button
                      onClick={() => void openCreditProfile(p.github).catch((err) => console.error("could not open the profile", err))}
                      aria-label={`Perfil de GitHub de ${p.name}`}
                      title={`github.com/${p.github}`}
                      className="hb-s2"
                      style={{ ...botonFila, height: 24, padding: "0 9px", borderRadius: 6, fontSize: 11, fontWeight: 600, display: "flex", alignItems: "center", gap: 5, flex: "0 0 auto" }}
                    >
                      <ExternalLink size={12} />@{p.github}
                    </button>
                  </div>
                ))}
              </div>

              {/* Lo más parecido a un «Acerca de» que tiene la app: el manual pone aquí
                  el logotipo con el símbolo a 64 px. */}
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, color: "var(--text-3)", fontSize: 11, padding: "14px 0 4px" }}>
                <Logotipo cuerpo={64 / (1.14 * (244 / 200))} />
                <span>Versión {__APP_VERSION__} · Hecho con cuidado para el ministerio de alabanza</span>
              </div>
          </>
        )}
      </div>
    </div>
  );
}

/** `12345678` → `12,3 MB`, para una descarga en curso. */
function megas(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Las personas que pueden cantar en el culto, y de paso dónde se quitan.
 *
 * Este listado no es catálogo: sirve al filtro «Hoy cantan» de la biblioteca y
 * a las casillas de «Se la saben» del panel. Quitar a alguien borra también lo
 * que se le sabía, y por eso el botón va con la palabra entera y no solo con
 * un icono.
 */
function SingerManagement() {
  const singers = useStore((s) => s.singers);
  const add = useStore((s) => s.addSinger);
  const rename = useStore((s) => s.renameSinger);
  const remove = useStore((s) => s.deleteSinger);
  const preguntar = useStore((s) => s.askSingersAtEnd);
  const setPreguntar = useStore((s) => s.setAskSingersAtEnd);
  const [nuevo, setNuevo] = useState("");
  const [editando, setEditando] = useState<{ id: string; nombre: string } | null>(null);

  const confirmarNuevo = () => {
    if (!nuevo.trim()) return;
    add(nuevo.trim());
    setNuevo("");
  };

  return (
    <div style={tarjeta}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 10 }}>
        <h2 style={{ ...h2Style, margin: 0, flex: "0 0 auto" }}>Cantantes</h2>
        <p style={{ ...pStyle, minWidth: 0 }}>Las personas que pueden cantar en el culto.</p>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 6 }}>
        <input
          value={nuevo}
          onChange={(e) => setNuevo(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") confirmarNuevo();
          }}
          placeholder="Añadir cantante…"
          className="in-focus"
          style={{
            flex: 1,
            height: 28,
            border: "1px solid var(--border-2)",
            background: "var(--surface-2)",
            borderRadius: 6,
            padding: "0 8px",
            fontSize: 12,
            color: "var(--text)",
            outline: "none",
          }}
        />
        <button
          onClick={confirmarNuevo}
          disabled={!nuevo.trim()}
          className="hb-s2"
          style={{ ...botonFila, height: 28, display: "flex", alignItems: "center", gap: 5 }}
        >
          <Plus size={13} strokeWidth={2.2} />Añadir
        </button>
      </div>

      {singers.length === 0 && (
        <p style={{ ...pStyle, paddingTop: 9, borderTop: "1px solid var(--border)" }}>
          Todavía no hay cantantes registrados. Añade a quienes cantan en la iglesia para poder
          filtrar por ellos y apuntar quién se sabe cada canción.
        </p>
      )}

      {/* Aquí también, y no solo en el propio aviso: apagado allí, no volvía a
          salir y no quedaba dónde encenderlo. */}
      {singers.length > 0 && (
        <label style={{ display: "flex", alignItems: "flex-start", gap: 9, padding: "9px 0", borderTop: "1px solid var(--border)", cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={preguntar}
            onChange={(e) => setPreguntar(e.target.checked)}
            aria-describedby="preguntar-cantantes-ayuda"
            style={{ width: 15, height: 15, margin: "1px 0 0", flex: "0 0 auto", accentColor: "var(--primary)" }}
          />
          <div>
            <div style={{ fontSize: 12, fontWeight: 600 }}>Preguntar al terminar una canción quién se la sabe</div>
            <div id="preguntar-cantantes-ayuda" style={{ fontSize: 11, color: "var(--text-3)", marginTop: 1 }}>
              Pregunta por las canciones que no tienen a nadie apuntado. Con «Hoy cantan» puesto, por los de hoy.
            </div>
          </div>
        </label>
      )}

      {singers.map((c) => (
        <div
          key={c.id}
          style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderTop: "1px solid var(--border)" }}
        >
          <Mic2 size={14} color="var(--text-3)" style={{ flex: "0 0 auto" }} />
          {editando?.id === c.id ? (
            <>
              <input
                value={editando.nombre}
                onChange={(e) => setEditando({ ...editando, nombre: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    rename(c.id, editando.nombre);
                    setEditando(null);
                  }
                  if (e.key === "Escape") setEditando(null);
                }}
                autoFocus
                className="in-focus"
                style={{
                  flex: 1,
                  height: 26,
                  border: "1px solid var(--primary)",
                  background: "var(--surface-2)",
                  borderRadius: 6,
                  padding: "0 7px",
                  fontSize: 12,
                  color: "var(--text)",
                  outline: "none",
                }}
              />
              <button
                onClick={() => {
                  rename(c.id, editando.nombre);
                  setEditando(null);
                }}
                className="hb-s2"
                style={{ ...botonFila, height: 26 }}
              >
                Guardar
              </button>
            </>
          ) : (
            <>
              <div style={{ flex: 1, fontSize: 12, fontWeight: 500 }}>{c.nombre}</div>
              <button
                onClick={() => setEditando({ id: c.id, nombre: c.nombre })}
                className="hb-s2"
                style={{ ...botonFila, height: 26 }}
              >
                Renombrar
              </button>
              <button
                onClick={() => remove(c.id)}
                className="hb-danger"
                style={{ ...botonFila, height: 26, color: "var(--danger)", display: "flex", alignItems: "center", gap: 5 }}
              >
                <Trash2 size={12} strokeWidth={2.2} />Quitar
              </button>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * La prueba de audio y video (`lib/pruebaDeFormatos.ts`).
 *
 * Qué suena depende del equipo, así que se prueba en él: un archivo corto de
 * cada formato, uno detrás de otro, y la lista se va llenando a la vista. Los
 * que no suenan quedan descartados y el escáner deja de indexarlos.
 */
function PruebaDeFormatos() {
  const prueba = useStore((s) => s.pruebaDeFormatos);
  const descartados = useStore((s) => s.formatosDescartados);
  const scanning = useStore((s) => s.scanning);
  const probar = useStore((s) => s.probarFormatos);
  const probando = prueba.estado === "probando";
  const porExt = new Map(prueba.resultados.map((r) => [r.ext, r]));

  const fila = (m: Muestra) => {
    const r = porExt.get(m.ext);
    return (
      <li key={m.ext} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 0", borderTop: "1px solid var(--border)", fontSize: 12, minWidth: 0 }}>
        {r?.ok ? (
          <CircleCheck size={14} color="var(--primary)" style={{ flex: "0 0 auto" }} aria-hidden />
        ) : r ? (
          <CircleX size={14} color="var(--danger)" style={{ flex: "0 0 auto" }} aria-hidden />
        ) : (
          <span aria-hidden style={{ width: 14, height: 14, flex: "0 0 auto", borderRadius: "50%", border: "1.5px dashed var(--border-2)" }} />
        )}
        <span style={{ flex: 1, minWidth: 0 }}>
          {m.nombre}
          {r && !r.ok && r.motivo && <span style={{ display: "block", fontSize: "10.5px", color: "var(--text-3)" }}>{r.motivo}</span>}
        </span>
        <span style={{ flex: "0 0 auto", fontSize: 11, color: r?.ok ? "var(--text-2)" : r ? "var(--danger)" : "var(--text-3)" }}>
          {r?.ok ? "Se reproduce" : r ? "Descartado" : probando ? "Probando…" : ""}
        </span>
      </li>
    );
  };

  const columna = (titulo: string, tipo: Muestra["tipo"]) => (
    <div style={{ flex: "1 1 240px", minWidth: 0 }}>
      <h3 style={{ ...h2Style, fontSize: 11, color: "var(--text-2)", margin: "0 0 4px" }}>{titulo}</h3>
      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>{MUESTRAS.filter((m) => m.tipo === tipo).map(fila)}</ul>
    </div>
  );

  return (
    <div style={tarjeta}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, marginBottom: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={h2Style}>Prueba de audio y video</h2>
          <p style={pStyle}>
            Reproduce en silencio un archivo corto de cada formato en este equipo. Los que no suenan se descartan: no
            se indexan al escanear, y si ya hay canciones en ellos se te pregunta si quitarlas.
          </p>
        </div>
        <button
          onClick={() => void probar()}
          disabled={probando || scanning}
          title={scanning ? "Hay un escaneo en curso" : undefined}
          className="hb-s2"
          style={{ ...botonFila, height: 26, display: "flex", alignItems: "center", gap: 6, fontSize: "11.5px", fontWeight: 600, ...ocupadoStyle(probando || scanning) }}
        >
          <Play size={13} strokeWidth={2.2} />
          {probando ? "Probando…" : prueba.estado === "hecha" ? "Probar otra vez" : "Probar formatos"}
        </button>
      </div>
      {prueba.estado === "sinHacer" ? (
        <p style={{ ...pStyle, paddingTop: 9, borderTop: "1px solid var(--border)" }}>
          {descartados.length
            ? `Descartados en este equipo: ${descartados.map((e) => `.${e}`).join(", ")}.`
            : "Todavía no se ha probado: Cantoral intenta reproducir todos los formatos."}
        </p>
      ) : (
        <div aria-live="polite" style={{ display: "flex", flexWrap: "wrap", gap: "4px 18px" }}>
          {columna("Audio", "audio")}
          {columna("Video", "video")}
        </div>
      )}
    </div>
  );
}

/**
 * Abrir Cantoral al encender el equipo.
 *
 * Para el PC de la iglesia que se enciende el domingo y del que nadie quiere
 * acordarse de abrir nada. Apagado de fábrica: una app que se mete sola en el
 * arranque sin que nadie lo pidiera es justo lo que molesta. Lo que se ve es
 * lo que dice el sistema, que se pregunta cada vez que se abre esta pantalla.
 * Donde no existe —el navegador— la tarjeta no sale.
 */
/**
 * La pantalla de proyección. Todo video que se pone a sonar sale por ella.
 *
 * Es el único sitio donde se elige: se hace una vez, el día que se instala el
 * proyector, y no cada domingo.
 */
function AjustesDeProyeccion() {
  const cargarMonitores = useStore((s) => s.cargarMonitores);

  // Se vuelven a mirar al entrar: el proyector se conecta con la app abierta.
  useEffect(() => {
    void cargarMonitores();
  }, [cargarMonitores]);

  return (
    <div style={tarjeta}>
      <h2 style={h2Style}>Proyección</h2>
      <p style={{ ...pStyle, marginBottom: 8 }}>Todos los videos que pongas a sonar salen por esta pantalla; la pausa, el volumen y la siguiente se manejan desde la barra de abajo, y el sonido sale por el equipo. Si no hay otra pantalla conectada, el video se ve en el panel de la pista.</p>
      <SelectorDePantalla />
    </div>
  );
}

function AbrirConElSistema() {
  const activo = useStore((s) => s.abrirConElSistema);
  const cambiando = useStore((s) => s.cambiandoAbrirConElSistema);
  const leer = useStore((s) => s.leerAbrirConElSistema);
  const cambiar = useStore((s) => s.setAbrirConElSistema);

  useEffect(() => {
    void leer();
  }, [leer]);

  if (activo === null) return null;

  return (
    <div style={tarjeta}>
      <h2 style={h2Style}>Al encender el equipo</h2>
      <label className="casilla" style={{ position: "relative", display: "flex", alignItems: "flex-start", gap: 9, marginTop: 8, cursor: cambiando ? "progress" : "pointer" }}>
        <input
          type="checkbox"
          className="solo-lector"
          checked={activo}
          disabled={cambiando}
          onChange={(e) => void cambiar(e.target.checked)}
          aria-describedby="abrir-con-el-sistema-ayuda"
        />
        <div aria-hidden className="casilla-marca" style={{ width: 16, height: 16, borderRadius: 5, flex: "0 0 auto", marginTop: 1, display: "grid", placeItems: "center", ...(activo ? { background: "var(--primary-fill)" } : { border: "1.5px solid var(--border-2)", background: "var(--surface)" }) }}>
          {activo && <Check size={11} color="var(--on-primary)" strokeWidth={3} />}
        </div>
        <div>
          <div style={{ fontSize: 12, fontWeight: 600 }}>Abrir Cantoral al iniciar sesión en este equipo</div>
          <div id="abrir-con-el-sistema-ayuda" style={{ fontSize: 11, color: "var(--text-3)", marginTop: 1 }}>
            {isMacOS()
              ? "Se puede quitar también desde Ajustes del Sistema → General → Ítems de inicio de sesión."
              : "Se puede quitar también desde el Administrador de tareas → Aplicaciones de arranque."}
          </div>
        </div>
      </label>
    </div>
  );
}

function ConNegritas({ trozos }: { trozos: Trozo[] }) {
  return <>{trozos.map((t, i) => (t.negrita ? <strong key={i} style={{ color: "var(--text)", fontWeight: 600 }}>{t.texto}</strong> : <span key={i}>{t.texto}</span>))}</>;
}

/** Las notas de la versión nueva, como se escribieron en el CHANGELOG. */
function NotasDeVersion({ md }: { md: string }) {
  return (
    <div style={{ fontSize: 11, color: "var(--text-2)", margin: "0 0 9px", lineHeight: 1.6, maxHeight: 220, overflowY: "auto" }}>
      {bloquesDeNotas(md).map((b, i) =>
        b.tipo === "titulo" ? (
          <h3 key={i} style={{ fontSize: 11, fontWeight: 700, color: "var(--text)", margin: "8px 0 2px" }}>
            <ConNegritas trozos={b.trozos} />
          </h3>
        ) : b.tipo === "parrafo" ? (
          <p key={i} style={{ margin: "0 0 6px" }}>
            <ConNegritas trozos={b.trozos} />
          </p>
        ) : (
          <ul key={i} style={{ margin: "0 0 6px", paddingLeft: 16, listStyle: "disc" }}>
            {b.items.map((item, j) => (
              <li key={j} style={{ marginBottom: 2 }}>
                <ConNegritas trozos={item} />
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}

/**
 * Buscar e instalar una versión nueva.
 *
 * El público de esta app son PCs de iglesia sin nadie técnico cerca, así que
 * la comprobación al arrancar es callada y esto es lo que se ve cuando alguien
 * viene a mirar. El botón siempre contesta algo: silencio después de pulsar se
 * lee como que no funciona.
 */
function Actualizaciones() {
  const update = useStore((s) => s.update);
  const estado = useStore((s) => s.updateState);
  const error = useStore((s) => s.updateError);
  const progreso = useStore((s) => s.updateProgress);
  const checkForUpdate = useStore((s) => s.checkForUpdate);
  const installUpdate = useStore((s) => s.installUpdate);
  const alAbrir = useStore((s) => s.buscarActualizacionesAlAbrir);
  const setAlAbrir = useStore((s) => s.setBuscarActualizacionesAlAbrir);

  const buscando = estado === "checking";
  const bajando = estado === "downloading";
  const hay = update?.estado === "disponible";
  const conCasilla = update?.estado !== "sinConfigurar";
  const pct =
    progreso?.total && progreso.total > 0
      ? Math.min(100, Math.round((progreso.descargado / progreso.total) * 100))
      : null;

  return (
    <div style={tarjeta}>
      {/* El título, la versión y el botón de comprobar en una fila, como el
          resto de las tarjetas: lo que hay debajo solo aparece cuando hay algo
          que decir. */}
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, marginBottom: conCasilla || hay || estado !== "idle" ? 10 : 0 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 style={h2Style}>Actualizaciones</h2>
          <p style={pStyle}>
            Versión {__APP_VERSION__} ·{" "}
            {update?.estado === "sinConfigurar"
              ? "esta compilación no trae actualizaciones automáticas: descárgalas desde GitHub."
              : alAbrir
                ? "Cantoral mira si hay una versión nueva al abrirse, sin interrumpir."
                : "Cantoral solo busca una versión nueva cuando pulsas «Buscar ahora»."}
          </p>
        </div>
        <button
          onClick={() => void checkForUpdate(true)}
          disabled={buscando}
          className="hb-s2"
          style={{ ...botonFila, height: 26, display: "flex", alignItems: "center", gap: 6, fontSize: "11.5px", fontWeight: 600, ...ocupadoStyle(buscando) }}
        >
          <RefreshCw size={13} style={buscando ? { animation: "canSpin 1s linear infinite" } : undefined} />
          Buscar ahora
        </button>
      </div>

      {/* La única petición de red de la app (#146): una iglesia con una
          política de red estricta puede apagarla al abrir y seguir buscando a
          mano. Una compilación sin actualizador no tiene nada que apagar. */}
      {conCasilla && (
        <label className="casilla" style={{ position: "relative", display: "flex", alignItems: "flex-start", gap: 9, marginBottom: hay || estado !== "idle" ? 10 : 0, cursor: "pointer" }}>
          <input
            type="checkbox"
            className="solo-lector"
            checked={alAbrir}
            onChange={(e) => setAlAbrir(e.target.checked)}
            aria-describedby="actualizaciones-al-abrir-ayuda"
          />
          <div aria-hidden className="casilla-marca" style={{ width: 16, height: 16, borderRadius: 5, flex: "0 0 auto", marginTop: 1, display: "grid", placeItems: "center", ...(alAbrir ? { background: "var(--primary-fill)" } : { border: "1.5px solid var(--border-2)", background: "var(--surface)" }) }}>
            {alAbrir && <Check size={11} color="var(--on-primary)" strokeWidth={3} />}
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600 }}>Buscar actualizaciones al abrir Cantoral</div>
            <div id="actualizaciones-al-abrir-ayuda" style={{ fontSize: 11, color: "var(--text-3)", marginTop: 1 }}>
              Pide a GitHub el archivo de la última versión. No envía nada tuyo.
            </div>
          </div>
        </label>
      )}

      <div style={{ display: hay || estado !== "idle" ? "block" : "none", border: "1px solid var(--border)", borderRadius: 8, background: "var(--surface-2)", padding: "10px 11px" }}>
        {hay && update.estado === "disponible" ? (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 8 }}>
              <ArrowUpCircle size={15} color="var(--primary)" style={{ flex: "0 0 auto" }} />
              <span style={{ fontSize: 12, fontWeight: 600 }}>
                Cantoral {update.version} está disponible
                {fechaDeVersion(update.fecha) && (
                  <span style={{ fontWeight: 400, color: "var(--text-3)" }}>
                    {" "}· publicada el {fechaDeVersion(update.fecha)!.toLocaleDateString("es", { day: "numeric", month: "long", year: "numeric" })}
                  </span>
                )}
              </span>
            </div>
            {update.notas.trim() && <NotasDeVersion md={update.notas} />}
            {/* Hasta que exista el certificado de Apple, la app actualizada
                vuelve a quedar en cuarentena y macOS dirá que está dañada.
                Decirlo antes evita el susto. */}
            {isMacOS() && (
              <p style={{ display: "flex", gap: 7, alignItems: "flex-start", fontSize: "10.5px", color: "var(--text-3)", margin: "0 0 9px", lineHeight: 1.55 }}>
                <TriangleAlert size={14} style={{ flex: "0 0 auto", marginTop: 1 }} />
                <span>
                  En macOS, al abrirla de nuevo el sistema puede decir que la app está dañada, porque
                  todavía no está firmada. Se arregla con{" "}
                  <code style={{ fontSize: "11.5px" }}>xattr -dr com.apple.quarantine /Applications/Cantoral.app</code>.
                </span>
              </p>
            )}
            {bajando ? (
              <div>
                <div style={{ height: 6, borderRadius: 4, background: "var(--surface-3)", overflow: "hidden", marginBottom: 7 }}>
                  <div style={{ height: "100%", width: pct === null ? "100%" : `${pct}%`, background: "var(--primary)", transition: "width .2s", opacity: pct === null ? 0.5 : 1 }} />
                </div>
                <p style={{ fontSize: 12, color: "var(--text-3)", margin: 0 }}>
                  {pct === null
                    ? `Descargando… ${megas(progreso?.descargado ?? 0)}`
                    : `Descargando… ${pct}%`}{" "}
                  · Cantoral se reiniciará solo al terminar.
                </p>
              </div>
            ) : (
              <button onClick={installUpdate} className="hb-primary" style={{ height: 27, display: "flex", alignItems: "center", gap: 7, padding: "0 12px", borderRadius: 7, background: "var(--primary-fill)", color: "var(--on-primary)", fontSize: "11.5px", fontWeight: 600 }}>
                <Download size={13} />Reiniciar e instalar
              </button>
            )}
          </>
        ) : (
          <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11, color: "var(--text-2)" }}>
            {estado === "error" ? (
              <>
                <TriangleAlert size={14} color="var(--danger)" style={{ flex: "0 0 auto" }} />
                <span style={{ minWidth: 0 }}>No se pudo comprobar{error ? `: ${error}` : "."}</span>
              </>
            ) : update?.estado === "alDia" ? (
              <>
                <CircleCheck size={14} color="var(--primary)" style={{ flex: "0 0 auto" }} />
                Estás en la última versión.
              </>
            ) : (
              <span>Comprobando…</span>
            )}
          </span>
        )}
      </div>
    </div>
  );
}
