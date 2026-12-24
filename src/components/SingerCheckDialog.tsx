import { Check, Mic2, X } from "lucide-react";
import { useState } from "react";
import type { CSSProperties } from "react";
import type { Track } from "../lib/types";
import Modal from "./Modal";
import { useStore } from "../store";
import { ocupadoStyle } from "../lib/styles";

const btnBase: CSSProperties = {
  height: 36,
  padding: "0 14px",
  borderRadius: 9,
  fontSize: "12.5px",
  fontWeight: 600,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 7,
};

export default function SingerCheckDialog() {
  const avisoPistaId = useStore((s) => s.singerCheckTrack);
  const track = useStore((s) => s.tracks.find((t) => t.id === avisoPistaId));
  if (!avisoPistaId || !track) return null;
  // La `key` empieza de cero si la canción siguiente acaba con esto abierto.
  return <Aviso key={track.id} track={track} />;
}

function Aviso({ track }: { track: Track }) {
  const singers = useStore((s) => s.singers);
  const singingToday = useStore((s) => s.singingToday);
  const preguntar = useStore((s) => s.askSingersAtEnd);
  const setPreguntar = useStore((s) => s.setAskSingersAtEnd);
  const guardar = useStore((s) => s.saveSingersForTrack);
  const cerrar = useStore((s) => s.closeSingerCheck);

  const deHoy = singingToday.length > 0;
  const nombres = deHoy ? singingToday : singers.map((c) => c.nombre);
  // Se marcan todos los que haga falta y se guarda una vez, con «Guardar».
  const [elegidos, setElegidos] = useState<readonly string[]>(() => track.singers.filter((n) => nombres.includes(n)));

  const toggle = (nombre: string) =>
    setElegidos((v) => (v.includes(nombre) ? v.filter((n) => n !== nombre) : [...v, nombre]));

  return (
    <Modal
      labelledBy="aviso-singers-titulo"
      describedBy="aviso-singers-desc"
      onClose={cerrar}
      maxWidth={420}
      role="dialog"
    >
      <div style={{ padding: "20px 22px 18px" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 12, marginBottom: 14 }}>
          <div
            style={{
              width: 38,
              height: 38,
              borderRadius: "50%",
              background: "var(--primary-soft)",
              color: "var(--primary)",
              display: "grid",
              placeItems: "center",
              flex: "0 0 auto",
            }}
          >
            <Mic2 size={18} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 id="aviso-singers-titulo" className="display" style={{ fontSize: 18, margin: "0 0 4px" }}>
              ¿Quién se sabe «{track.titulo}»?
            </h2>
            <p id="aviso-singers-desc" style={{ margin: 0, fontSize: "12px", color: "var(--text-2)", lineHeight: 1.5 }}>
              {deHoy ? "Marca a los cantantes de hoy que se saben esta canción." : "Marca a los cantantes que se saben esta canción."}
            </p>
          </div>
          <button
            onClick={cerrar}
            aria-label="Cerrar"
            className="hb-s2t"
            style={{ width: 28, height: 28, borderRadius: 7, display: "grid", placeItems: "center", color: "var(--text-3)", flex: "0 0 auto" }}
          >
            <X size={14} />
          </button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 7, marginBottom: 14, maxHeight: "min(320px, 45vh)", overflowY: "auto" }}>
          {nombres.map((nombre) => {
            const activo = elegidos.includes(nombre);
            return (
              <button
                key={nombre}
                onClick={() => toggle(nombre)}
                role="checkbox"
                aria-checked={activo}
                className="hb-s2"
                style={{
                  width: "100%",
                  height: 40,
                  flex: "0 0 auto",
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  padding: "0 12px",
                  borderRadius: 9,
                  border: `1px solid ${activo ? "var(--primary)" : "var(--border-2)"}`,
                  background: activo ? "var(--primary-soft)" : "var(--surface-2)",
                  color: "var(--text)",
                  fontSize: "13px",
                  fontWeight: 600,
                  textAlign: "left",
                }}
              >
                <span
                  style={{
                    width: 18,
                    height: 18,
                    borderRadius: 5,
                    border: `1.5px solid ${activo ? "var(--primary)" : "var(--border-2)"}`,
                    background: activo ? "var(--primary)" : "transparent",
                    display: "grid",
                    placeItems: "center",
                    color: "#fff",
                    flex: "0 0 auto",
                  }}
                >
                  {activo && <Check size={11} strokeWidth={3} />}
                </span>
                {nombre}
              </button>
            );
          })}
        </div>

        <label
          style={{ display: "flex", alignItems: "center", gap: 7, fontSize: "11.5px", color: "var(--text-2)", cursor: "pointer", marginBottom: 14 }}
        >
          <input
            type="checkbox"
            checked={preguntar}
            onChange={(e) => setPreguntar(e.target.checked)}
            style={{ width: 15, height: 15, accentColor: "var(--primary)" }}
          />
          Preguntar al terminar cada canción
        </label>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <button
            onClick={() => guardar([])}
            className="hb-s2"
            style={{ ...btnBase, border: "1px solid var(--border-2)", background: "var(--surface-2)", color: "var(--text)" }}
          >
            Nadie se la sabe
          </button>
          <button
            onClick={() => guardar([...elegidos])}
            disabled={elegidos.length === 0}
            className="hb-primary"
            style={{ ...btnBase, background: "var(--primary-fill)", color: "var(--on-primary)", ...ocupadoStyle(elegidos.length === 0) }}
          >
            Guardar
          </button>
        </div>
      </div>
    </Modal>
  );
}
