import { backend } from "../lib/backend";
import type { Contexto, Get, Set } from "./contexto";
import { cur, queueForView, playQueue } from "./selectores";
import { singersToAsk } from "./singers";
import type { CantoralState } from "./tipos";
import { rutaProyectable } from "../lib/proyeccion";
import { anterior, siguiente, siguienteModo, type ModoRepetir } from "../lib/cola";

// Parte del store (#134). Ver src/store/index.ts.
// El reproductor y su cola.

export interface ReproductorSlice {
  /** Ordered track ids the transport walks through (a culto list, or the library). */
  queue: string[];
  /**
   * De dónde salió la cola que está sonando.
   *
   * No se puede deducir mirándola: una cola de culto y una de biblioteca son
   * las dos una lista de ids, y el culto puede haber cambiado desde que se
   * puso a sonar. Se apunta al ponerla, que es el único momento en que se
   * sabe con seguridad.
   */
  queueOrigen: "biblioteca" | "culto" | "temporal";

  // ---- player ----
  playerId: string;
  playing: boolean;
  /**
   * Si algo ha sonado en esta sesión. Hasta entonces la barra del reproductor
   * no se muestra: enseñaba una canción cualquiera que no estaba sonando. Una
   * vez que suena algo se queda, también en pausa, porque es desde donde se
   * reanuda.
   */
  haSonado: boolean;
  posSec: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  /** «Sin repetir», «Repetir la lista» o «Repetir la canción». */
  repeat: ModoRepetir;
  /**
   * Las que ya sonaron en esta vuelta en aleatorio, para que ninguna se repita
   * antes de que suenen todas. Se vacía al poner otra cola o al cambiar el
   * aleatorio.
   */
  sonadas: string[];

  play: (id: string, queue?: string[]) => void;
  togglePlay: () => void;
  /**
   * Al acabarse una pista: la misma con «Repetir la canción»; la siguiente si
   * suena una lista; y si se eligió suelta en la biblioteca, se para.
   */
  advance: () => void;
  /** Poner el transporte en una pista, abriendo lo que haga falta para verla. */
  irAPista: (id: string) => void;
  prev: () => void;
  next: () => void;
  toggleShuffle: () => void;
  toggleRepeat: () => void;
  toggleMute: () => void;
  seekToFraction: (f: number) => void;
  setVolume: (f: number) => void;

  tick: () => void;
}

export function crearReproductor(set: Set, get: Get, ctx: Contexto): ReproductorSlice {
  const { toast } = ctx;

  /**
   * Poner el transporte en una pista.
   *
   * Un video abre el panel de detalle, que es donde se ve si no sale por el
   * proyector y donde se mira de cerca la pista que suena si sale.
   */
  const patchDeIrA = (id: string): Partial<CantoralState> => {
    const t = get().tracks.find((x) => x.id === id);
    return t?.video ? { playerId: id, posSec: 0, detailOpen: true, selId: id } : { playerId: id, posSec: 0 };
  };
  return {
    queue: [],
    queueOrigen: "biblioteca",

    playerId: "",
    playing: false,
    haSonado: false,
    posSec: 0,
    volume: 0.72,
    muted: false,
    shuffle: false,
    repeat: "no",
    sonadas: [],
    play: (id, queue) => {
      const s = get();
      const t = s.tracks.find((x) => x.id === id);
      if (!t) return;
      if (t.missing) {
        toast("El archivo no se encuentra en el disco", { tipo: "error" });
        return;
      }
      // Playing from a culto list queues that list, so the transport follows the
      // service order instead of falling back to whatever the library shows.
      //
      // Un video se reproduce dentro, como cualquier otra pista. Esto se lo
      // pasaba al reproductor del sistema, que en mitad de un culto significaba
      // otra ventana encima de la proyección, otro volumen y otra cola — con la
      // lista del culto quedándose atrás.
      //
      // Todo de una vez y no «play» y luego la pista: quien vigila el play
      // para sacar un video por el proyector vería un instante la pista de
      // antes sonando, y la proyectaría.
      set({ sonadas: [], queue: queue ?? queueForView(s), queueOrigen: s.view === "lista" ? "culto" : s.view === "temporal" ? "temporal" : "biblioteca", playing: true, ...patchDeIrA(id) });
      // Volver a darle al mismo video que ya estaba en el proyector lo empieza
      // otra vez, como a cualquier pista: la pista no cambia, así que la
      // salida no se entera sola.
      if (s.proyeccionPista === id) get().proyectar({ orden: "buscar", src: rutaProyectable(t), pos: 0 });
    },
    togglePlay: () => {
      const s = get();
      const t = cur(s);
      // Reanudar un video que se pausó al cerrar el panel (#125): sin el panel
      // no hay `<video>` que suene, así que se vuelve a abrir en esa pista, como
      // hace `irAPista` al llegar a un video. Uno que está en el proyector no
      // depende del panel.
      if (!s.playing && t?.video && s.proyeccionPista !== t.id && !(s.detailOpen && s.selId === t.id)) {
        if (s.selId !== t.id) get().flushEdit();
        set({ playing: true, detailOpen: true, selId: t.id, saveState: "idle" });
        return;
      }
      set({ playing: !s.playing });
    },
    advance: () => {
      const s = get();
      // «Repetir la canción»: la misma, desde el principio.
      if (s.repeat === "una") {
        set({ posSec: 0, playing: true });
        return;
      }
      // Al terminar se pregunta quién se la sabe (ver `singersToAsk`).
      // Proyectando se sigue preguntando: el aviso vive en la ventana de
      // control y la de salida ni se entera — la de salida solo enseña lo que
      // el reproductor le manda.
      if (s.playerId && singersToAsk(s, s.playerId).length > 0) {
        set({ singerCheckTrack: s.playerId });
      }
      // Una canción elegida suelta en la biblioteca es esa canción: al acabarse
      // se para. Lo que viene detrás en la tabla no lo pidió nadie. Solo sigue
      // sola una lista, guardada o temporal; el botón de «Siguiente» sigue
      // yendo a la de al lado, porque ahí sí se está pidiendo.
      if (s.queueOrigen === "biblioteca") {
        // Un video suelto suelta el proyector, que se queda abierto y en
        // negro: si no, su último fotograma seguiría ahí delante de todos.
        // Darle al play otra vez lo vuelve a sacar.
        const enSalida = !!s.proyeccionPista && s.proyeccionPista === s.playerId;
        set({ playing: false, posSec: 0, sonadas: [], ...(enSalida ? { proyeccionPista: null } : {}) });
        if (enSalida) get().proyectar({ vista: { modo: "negro" } });
        return;
      }
      get().next();
    },
    prev: () => {
      const s = get();
      const id = anterior(playQueue(s), s.playerId, s.repeat);
      if (!id || id === s.playerId) {
        // La primera de la cola: se vuelve a empezar, no se salta a la última.
        set({ posSec: 0 });
        return;
      }
      get().irAPista(id);
    },
    next: () => {
      const s = get();
      const paso = siguiente(playQueue(s), s.playerId, { aleatorio: s.shuffle, repetir: s.repeat, sonadas: s.sonadas });
      if (!paso.id) {
        // Se acabó la cola y nadie pidió repetir: se para en la última, en vez
        // de volver a empezar sola.
        set({ playing: false, posSec: 0, sonadas: [] });
        return;
      }
      set({ sonadas: paso.sonadas });
      get().irAPista(paso.id);
    },

    irAPista: (id) => set(patchDeIrA(id)),
    toggleShuffle: () => set((s) => ({ shuffle: !s.shuffle, sonadas: [] })),
    toggleRepeat: () => set((s) => ({ repeat: siguienteModo(s.repeat) })),
    toggleMute: () => set((s) => ({ muted: !s.muted })),
    seekToFraction: (f) => {
      const s = get();
      const t = cur(s);
      if (!t) return;
      const pos = Math.round(Math.min(1, Math.max(0, f)) * t.durSec);
      set({ posSec: pos });
      // Un video en el proyector lo mueve la salida, que es la que lo tiene.
      if (s.proyeccionPista === t.id) get().proyectar({ orden: "buscar", src: rutaProyectable(t), pos });
    },
    setVolume: (f) => set({ volume: Math.min(1, Math.max(0, f)), muted: false }),

    tick: () => {
      const s = get();
      if (!s.playing) return;
      const t = cur(s);
      if (!t) return;
      // When a real file is loaded (Tauri), its <audio> or <video> element
      // drives posSec via timeupdate and the queue via onEnded — the simulated
      // timer only runs where there is no file to play. Videos used to be left out, so the bar
      // kept advancing over a video the closed panel had silenced, and two
      // writers raced on posSec while it was open (#125).
      if (backend().reproduceArchivos && t.path && !t.missing) return;
      const p = s.posSec + 1;
      if (p >= t.durSec) get().advance();
      else set({ posSec: p });
    },
  };
}
