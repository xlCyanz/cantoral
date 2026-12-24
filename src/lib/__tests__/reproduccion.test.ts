// Cantoral ya no le pasa ningún archivo al reproductor del sistema (#81). Lo
// que se fija aquí es lo que hace en su lugar: que un video se reproduzca
// dentro, que la única superficie donde se puede ver se abra sola al llegar a
// él, y de dónde sale la cola que suena.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Track } from "../types";

const openProjectionCmd = vi.fn<(m: number) => Promise<void>>();
const setProjectionCmd = vi.fn<(c: unknown) => Promise<void>>();

vi.mock("../api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api")>()),
  isTauri: () => true,
  projectionMonitors: () => Promise.resolve([]),
  openProjectionCmd: (m: number) => openProjectionCmd(m),
  closeProjectionCmd: () => Promise.resolve(),
  setProjectionCmd: (c: unknown) => setProjectionCmd(c),
  onProjectionState: () => Promise.resolve(() => {}),
  onProjectionReady: () => Promise.resolve(() => {}),
}));

const { detalleDeOmitidos, useStore } = await import("../../store");
const initial = useStore.getState();

function pista(id: string, over: Partial<Track> = {}): Track {
  return {
    id,
    titulo: `Pista ${id}`,
    artista: "Coro",
    album: "",
    dur: "3:00",
    durSec: 180,
    formato: "MP3",
    carpeta: "Música",
    fav: false,
    missing: false,
    singers: [],
    added: 0,
    path: `/m/${id}.mp3`,
    ...over,
  };
}

const CANCION = pista("a");
const VIDEO = pista("v", { video: true, path: "/m/v.mp4", formato: "MP4" });

beforeEach(() => {
  useStore.setState(initial, true);
  openProjectionCmd.mockReset();
  setProjectionCmd.mockReset();
  openProjectionCmd.mockResolvedValue(undefined);
  setProjectionCmd.mockResolvedValue(undefined);
  useStore.setState({
    tracks: [CANCION, VIDEO],
    curPlaylist: "p1",
    plOrder: { p1: ["a", "v"] },
    queue: ["a", "v"],
    view: "biblioteca",
    detailOpen: false,
    selId: "",
    playerId: "",
    playing: false,
  });
});

describe("reproducir un video", () => {
  it("lo pone en el transporte de la app, no en otro programa", () => {
    useStore.getState().play("v");

    const s = useStore.getState();
    expect(s.playerId).toBe("v");
    expect(s.playing).toBe(true);
  });

  it("y abre el panel de detalle, que es donde se puede ver", () => {
    // Sin el panel, el video sonaría sin que nadie lo viera: es la única
    // superficie de video de esta ventana.
    useStore.getState().play("v");

    const s = useStore.getState();
    expect(s.detailOpen).toBe(true);
    expect(s.selId).toBe("v");
  });

  it("una canción no abre nada", () => {
    useStore.getState().play("a");

    expect(useStore.getState().detailOpen).toBe(false);
  });

  it("llegar al video con «siguiente» también lo abre", () => {
    // Pasa solo, al acabarse la canción anterior de la lista del culto.
    useStore.getState().play("a");

    useStore.getState().next();

    const s = useStore.getState();
    expect(s.playerId).toBe("v");
    expect(s.detailOpen).toBe(true);
    expect(s.selId).toBe("v");
  });

  it("y llegar al video hacia atrás, igual", () => {
    // Desde la primera, «Anterior» solo da la vuelta con «Repetir la lista».
    useStore.setState({ playerId: "a", repeat: "lista" });

    useStore.getState().prev();

    expect(useStore.getState().playerId).toBe("v");
    expect(useStore.getState().detailOpen).toBe(true);
  });

  it("cambiar de pista pone el tiempo a cero", () => {
    useStore.setState({ playerId: "a", posSec: 95 });

    useStore.getState().next();

    expect(useStore.getState().posSec).toBe(0);
  });

  it("un archivo que no está sigue sin reproducirse, y se dice", () => {
    useStore.setState({ tracks: [pista("x", { missing: true })] });

    useStore.getState().play("x");

    expect(useStore.getState().playerId).toBe("");
    expect(useStore.getState().toast?.type).toBe("error");
  });
});

describe("el aviso de lo que el escaneo no indexó", () => {
  it("con cero no hay detalle: no hay nada que decir", () => {
    expect(detalleDeOmitidos(0)).toBeUndefined();
    expect(detalleDeOmitidos(-1)).toBeUndefined();
  });

  it("con uno, en singular", () => {
    expect(detalleDeOmitidos(1)).toBe("1 archivo se quedó fuera: la prueba de audio y video dijo que este equipo no reproduce su formato.");
  });

  it("con varios, en plural", () => {
    // Saltárselos en silencio sería peor que no tenerlos: quien ve que faltan
    // tres canciones no sabría si es por el formato o porque algo se rompió.
    expect(detalleDeOmitidos(3)).toBe("3 archivos se quedaron fuera: la prueba de audio y video dijo que este equipo no reproduce su formato.");
  });

  it("dice también los que no se pudieron leer (#131)", () => {
    expect(detalleDeOmitidos(0, 1)).toBe("1 archivo no se pudo leer y entró solo con su nombre.");
    expect(detalleDeOmitidos(2, 3)).toBe(
      "2 archivos se quedaron fuera: la prueba de audio y video dijo que este equipo no reproduce su formato. 3 archivos no se pudieron leer y entraron solo con su nombre.",
    );
  });
});

describe("de dónde sale lo que suena", () => {
  it("dar a play en la biblioteca deja la cola de la biblioteca", () => {
    // La barra lo dice, y hace falta: poner una canción suelta en mitad de un
    // culto deja el transporte siguiendo la biblioteca, y sin decirlo nadie se
    // enteraría hasta que sonara lo que no tocaba.
    useStore.setState({ view: "biblioteca" });

    useStore.getState().play("a");

    expect(useStore.getState().queueOrigen).toBe("biblioteca");
  });

  it("y darle desde un culto abierto deja la del culto", () => {
    useStore.setState({ view: "lista" });

    useStore.getState().play("a");

    expect(useStore.getState().queueOrigen).toBe("culto");
  });

  it("pasar de pista no cambia de dónde salió la cola", () => {
    useStore.setState({ view: "lista" });
    useStore.getState().play("a");

    useStore.getState().next();

    expect(useStore.getState().queueOrigen).toBe("culto");
  });
});

describe("el video y el panel que lo muestra (#125)", () => {
  // El video en el panel: sin proyectarlo. Lo que pasa cuando sale por el
  // proyector está en videoAlProyector.test.ts.
  beforeEach(() => useStore.setState({ proyectarVideos: false }));

  it("con un video real en Tauri, tick no mueve posSec", () => {
    // El `<video>` manda con su `timeupdate`; un segundo reloj escribiendo
    // encima avanzaba la barra aunque el video ya no sonara.
    useStore.getState().play("v");
    useStore.setState({ posSec: 10 });

    useStore.getState().tick();

    expect(useStore.getState().posSec).toBe(10);
  });

  it("ni pasa a la siguiente por su cuenta: eso lo dice `onEnded`", () => {
    useStore.getState().play("v");
    useStore.setState({ posSec: 179 });

    useStore.getState().tick();

    expect(useStore.getState().playerId).toBe("v");
  });

  it("cerrar el panel con el video sonando lo pausa, y lo dice", () => {
    useStore.getState().play("v");

    useStore.getState().closeDetail();

    const s = useStore.getState();
    expect(s.detailOpen).toBe(false);
    expect(s.playing).toBe(false);
    expect(s.toast?.titulo).toBe("El video se pausa al cerrar el panel");
  });

  it("cerrar el panel con una canción sonando no la toca", () => {
    useStore.getState().play("a");
    useStore.setState({ selId: "v", detailOpen: true });

    useStore.getState().closeDetail();

    expect(useStore.getState().playing).toBe(true);
  });

  it("abrir otra pista en el panel también pausa el video", () => {
    // El panel enseña `selId`, no lo que suena: al cambiar de fila el `<video>`
    // se queda sin su pista y se calla.
    useStore.getState().play("v");

    useStore.getState().onRowClick("a");

    const s = useStore.getState();
    expect(s.selId).toBe("a");
    expect(s.playing).toBe(false);
  });

  it("volver a darle a play reabre el panel en el video", () => {
    useStore.getState().play("v");
    useStore.getState().closeDetail();

    useStore.getState().togglePlay();

    const s = useStore.getState();
    expect(s.playing).toBe(true);
    expect(s.detailOpen).toBe(true);
    expect(s.selId).toBe("v");
  });
});

describe("al acabarse una canción", () => {
  const OTRA = pista("b");
  beforeEach(() => useStore.setState({ tracks: [CANCION, OTRA], plOrder: { p1: ["a", "b"] }, repeat: "no", shuffle: false, singingToday: [] }));

  it("elegida suelta en la biblioteca, se para y no sigue con la de al lado", () => {
    useStore.getState().play("a");
    useStore.getState().advance();
    expect(useStore.getState()).toMatchObject({ playerId: "a", playing: false, posSec: 0 });
  });

  it("tampoco sigue en aleatorio ni con «Repetir la lista»: no hay lista", () => {
    useStore.setState({ shuffle: true, repeat: "lista" });
    useStore.getState().play("a");
    useStore.getState().advance();
    expect(useStore.getState()).toMatchObject({ playerId: "a", playing: false });
  });

  it("con «Repetir la canción» se repite", () => {
    useStore.setState({ repeat: "una" });
    useStore.getState().play("a");
    useStore.getState().advance();
    expect(useStore.getState()).toMatchObject({ playerId: "a", playing: true });
  });

  it("el botón de siguiente sí pasa a la de al lado, y esa también se para al acabar", () => {
    useStore.getState().play("a");
    useStore.getState().next();
    expect(useStore.getState()).toMatchObject({ playerId: "b", playing: true });
    useStore.getState().prev();
    useStore.getState().advance();
    expect(useStore.getState()).toMatchObject({ playerId: "a", playing: false });
  });

  it("desde una lista, guardada o temporal, sigue con la siguiente", () => {
    useStore.setState({ view: "lista" });
    useStore.getState().play("a");
    // Mirar otra vista mientras suena no cambia de dónde salió la cola.
    useStore.setState({ view: "biblioteca" });
    useStore.getState().advance();
    expect(useStore.getState()).toMatchObject({ playerId: "b", playing: true });

    useStore.setState({ view: "temporal", temporal: ["b", "a"] });
    useStore.getState().play("b");
    useStore.getState().advance();
    expect(useStore.getState()).toMatchObject({ playerId: "a", playing: true });
  });
});
