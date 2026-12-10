import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { CircleHelp, X } from "lucide-react"
import { Button } from "./ui"
import { cn } from "@/lib/utils"

// ============================================================
// Tutorial guiado: destaca, um por vez, os elementos marcados com
// data-tutorial="..." e explica cada um num balão ao lado.
//
// Cada tela informa os seus passos com useTutorialDaTela(); o botão
// "?" da barra do topo (BotaoTutorial) abre o tutorial da tela atual.
// ============================================================
export interface PassoTutorial {
  alvo: string // valor do atributo data-tutorial do elemento destacado
  titulo: string
  texto: string
}

const FOLGA = 6 // espaço entre o elemento e a borda do destaque
const DISTANCIA = 10 // espaço entre o destaque e o balão
const BORDA = 12 // distância mínima do balão até a borda da tela

// último passo de toda tela: mostra onde rever o tutorial
const PASSO_AJUDA: PassoTutorial = {
  alvo: "ajuda",
  titulo: "Rever o tutorial",
  texto: "Clique neste ponto de interrogação, na barra do topo, sempre que quiser rever o tutorial da tela em que você está.",
}

const elementoDoPasso = (alvo: string) => document.querySelector<HTMLElement>(`[data-tutorial="${alvo}"]`)

interface TutorialContextType {
  disponivel: boolean // a tela atual tem tutorial
  aberto: boolean
  abrir: () => void
  definir: (passos: PassoTutorial[] | null) => void
}

const TutorialContext = createContext<TutorialContextType | null>(null)

export function TutorialProvider({ children }: { children: ReactNode }) {
  const [passos, setPassos] = useState<PassoTutorial[] | null>(null)
  const [aberto, setAberto] = useState(false)

  // a tela saiu (troca de rota): some o botão e fecha o tutorial
  const definir = useCallback((novos: PassoTutorial[] | null) => {
    setPassos(novos)
    if (!novos) setAberto(false)
  }, [])

  const valor = useMemo<TutorialContextType>(
    () => ({ disponivel: !!passos?.length, aberto, abrir: () => setAberto(true), definir }),
    [passos, aberto, definir],
  )

  return (
    <TutorialContext.Provider value={valor}>
      {children}
      <Tutorial aberto={aberto} onFechar={() => setAberto(false)} passos={passos ? [...passos, PASSO_AJUDA] : []} />
    </TutorialContext.Provider>
  )
}

function useTutorialContext() {
  const ctx = useContext(TutorialContext)
  if (!ctx) throw new Error("useTutorialDaTela/BotaoTutorial precisam estar dentro de <TutorialProvider>")
  return ctx
}

/** Registra os passos do tutorial da tela enquanto ela está aberta. Devolve se o tutorial está aberto. */
export function useTutorialDaTela(passos: PassoTutorial[]): boolean {
  const { definir, aberto } = useTutorialContext()
  // compara pelo conteúdo: a tela pode recriar a lista a cada renderização
  const chave = JSON.stringify(passos)
  useEffect(() => definir(JSON.parse(chave) as PassoTutorial[]), [chave, definir])
  useEffect(() => () => definir(null), [definir])
  return aberto
}

/** Botão "?" da barra do topo: só aparece nas telas que têm tutorial. */
export function BotaoTutorial() {
  const { disponivel, abrir } = useTutorialContext()
  if (!disponivel) return null
  return (
    <Button
      variante="ghost"
      tamanho="icon"
      data-tutorial="ajuda"
      onClick={abrir}
      aria-label="Como usar esta tela"
      title="Como usar esta tela"
    >
      <CircleHelp className="h-5 w-5" />
    </Button>
  )
}

function Tutorial({
  aberto,
  onFechar,
  passos,
}: {
  aberto: boolean
  onFechar: () => void
  passos: PassoTutorial[]
}) {
  const [visiveis, setVisiveis] = useState<PassoTutorial[]>([])
  const [indice, setIndice] = useState(0)
  const [alvo, setAlvo] = useState<DOMRect | null>(null)
  const [posicao, setPosicao] = useState<{ top: number; left: number } | null>(null)
  const balao = useRef<HTMLDivElement>(null)
  const idTitulo = useId()
  const idTexto = useId()
  const passosRef = useRef(passos)
  passosRef.current = passos
  const fecharRef = useRef(onFechar)
  fecharRef.current = onFechar

  const passo = aberto ? visiveis[indice] : undefined
  const ultimo = indice === visiveis.length - 1
  const avancar = () => (ultimo ? fecharRef.current() : setIndice((i) => Math.min(i + 1, visiveis.length - 1)))
  const voltar = () => setIndice((i) => Math.max(i - 1, 0))
  const avancarRef = useRef(avancar)
  avancarRef.current = avancar

  // Ao abrir, pula os passos cujo elemento não está na tela (ex.: botões só do administrador)
  // e, ao fechar, devolve o foco para quem abriu o tutorial
  useEffect(() => {
    if (!aberto) return
    const anterior = document.activeElement as HTMLElement | null
    setVisiveis(passosRef.current.filter((p) => elementoDoPasso(p.alvo)))
    setIndice(0)
    return () => {
      setAlvo(null)
      setPosicao(null)
      anterior?.focus?.()
    }
  }, [aberto])

  // Rola até o elemento do passo e acompanha a posição dele na tela
  useEffect(() => {
    if (!passo) return
    const el = elementoDoPasso(passo.alvo)
    if (!el) return
    const reduzir = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false
    el.scrollIntoView({ block: "center", behavior: reduzir ? "auto" : "smooth" })
    const medir = () => setAlvo(el.getBoundingClientRect())
    medir()
    window.addEventListener("scroll", medir, true)
    window.addEventListener("resize", medir)
    balao.current?.querySelector<HTMLButtonElement>("[data-avancar]")?.focus()
    return () => {
      window.removeEventListener("scroll", medir, true)
      window.removeEventListener("resize", medir)
    }
  }, [passo])

  // Balão abaixo do elemento; sem espaço, acima; sem espaço nenhum, no pé da tela
  useLayoutEffect(() => {
    if (!alvo || !balao.current) return
    const { offsetWidth: w, offsetHeight: h } = balao.current
    const vw = window.innerWidth
    const vh = window.innerHeight
    const left = Math.min(Math.max(alvo.left + alvo.width / 2 - w / 2, BORDA), vw - w - BORDA)
    const abaixo = alvo.bottom + FOLGA + DISTANCIA
    const acima = alvo.top - FOLGA - DISTANCIA - h
    const top = abaixo + h <= vh - BORDA ? abaixo : acima >= BORDA ? acima : vh - h - BORDA
    setPosicao({ top, left })
  }, [alvo, passo])

  useEffect(() => {
    if (!aberto) return
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.stopPropagation()
        fecharRef.current()
      } else if (ev.key === "ArrowRight") {
        avancarRef.current()
      } else if (ev.key === "ArrowLeft") {
        voltar()
      } else if (ev.key === "Tab" && balao.current) {
        // prende o foco nos botões do balão
        const itens = Array.from(balao.current.querySelectorAll<HTMLElement>("button:not([disabled])"))
        if (itens.length === 0) return
        const inicio = itens[0]
        const fim = itens[itens.length - 1]
        if (!balao.current.contains(document.activeElement)) {
          ev.preventDefault()
          inicio.focus()
        } else if (ev.shiftKey && document.activeElement === inicio) {
          ev.preventDefault()
          fim.focus()
        } else if (!ev.shiftKey && document.activeElement === fim) {
          ev.preventDefault()
          inicio.focus()
        }
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [aberto])

  if (!passo) return null
  return (
    <div className="fixed inset-0 z-[60]">
      {/* bloqueia cliques na página enquanto o tutorial está aberto */}
      <div className="absolute inset-0" aria-hidden="true" />
      {alvo && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed rounded-xl ring-2 ring-accent transition-all duration-300 motion-reduce:transition-none"
          style={{
            top: alvo.top - FOLGA,
            left: alvo.left - FOLGA,
            width: alvo.width + FOLGA * 2,
            height: alvo.height + FOLGA * 2,
            boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.55)",
          }}
        />
      )}
      <div
        ref={balao}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitulo}
        aria-describedby={idTexto}
        className="fixed w-[min(22rem,calc(100vw-1.5rem))] rounded-xl border border-border bg-card p-4 text-card-foreground shadow-xl"
        style={posicao ?? { top: 0, left: 0, visibility: "hidden" }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-muted-foreground">
              Passo {indice + 1} de {visiveis.length}
            </p>
            <h2 id={idTitulo} className="font-serif text-base font-semibold text-balance">
              {passo.titulo}
            </h2>
          </div>
          <Button variante="ghost" tamanho="icon" className="-mr-2 -mt-2" onClick={onFechar} aria-label="Fechar tutorial">
            <X className="h-4 w-4" />
          </Button>
        </div>
        <p id={idTexto} className="mt-2 text-sm text-muted-foreground text-pretty" aria-live="polite">
          {passo.texto}
        </p>
        <div className="mt-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1" aria-hidden="true">
            {visiveis.map((p, i) => (
              <span
                key={p.alvo}
                className={cn("h-1.5 rounded-full transition-all", i === indice ? "w-4 bg-primary" : "w-1.5 bg-border")}
              />
            ))}
          </div>
          <div className="flex gap-2">
            {indice > 0 && (
              <Button variante="outline" tamanho="sm" onClick={voltar}>
                Anterior
              </Button>
            )}
            <Button tamanho="sm" onClick={avancar} data-avancar>
              {ultimo ? "Concluir" : "Próximo"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
