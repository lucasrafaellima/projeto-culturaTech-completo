import { useState } from "react"
import {
  AlertTriangle,
  BookMarked,
  History,
  Clock,
  CircleDollarSign,
  Ban,
  CheckCircle2,
  BookmarkX,
  MessageSquareText,
  CalendarClock,
  Search,
  Mail,
} from "lucide-react"
import { useStore } from "@/lib/store"
import {
  Aviso,
  Badge,
  Button,
  Campo,
  Card,
  CardHeader,
  Indicador,
  Modal,
  Rodape,
  Textarea,
  Vazio,
  useAcao,
} from "@/components/ui"
import { SituacaoEmprestimo, TabelaHistorico, BadgeReserva } from "@/components/historico"
import { BadgeMulta, HistoricoMulta, descricaoMulta } from "@/components/multas"
import {
  DIAS_LEMBRETE,
  MAX_EXEMPLARES_SIMULTANEOS,
  MAX_RENOVACOES,
  MIN_JUSTIFICATIVA,
  MULTA_POR_DIA,
  PRAZO_EMPRESTIMO_DIAS,
  PRAZO_RESERVA_DIAS,
  labelTurno,
  horarioTurno,
} from "@/lib/constants"
import { navegar } from "@/lib/navigation"
import { formatCurrency, formatDate, formatDateTime, primeiroNome } from "@/lib/utils"
import { multaCorrente } from "@/lib/regras"
import { useTutorialDaTela, type PassoTutorial } from "@/components/tutorial"
import type { Multa } from "@/lib/types"

// Passos do tutorial, na ordem da tela. Os que não estão visíveis (ex.: o quadro de
// pendências de quem está em dia) são pulados pelo próprio tutorial.
const PASSOS_TUTORIAL: PassoTutorial[] = [
  {
    alvo: "boas-vindas",
    titulo: "Boas-vindas à Minha Área",
    texto:
      "Aqui você acompanha tudo o que é seu na biblioteca: empréstimos, reservas, multas, agendamentos de mesa, avisos de prazo e o histórico de leitura. Só você e a administração veem esses dados.",
  },
  {
    alvo: "pendencias",
    titulo: "Pendências",
    texto:
      "Aparece quando há devolução em atraso ou multa em aberto. Enquanto houver pendência, novos empréstimos e reservas ficam bloqueados. Devolva os livros e regularize as multas no balcão para liberar.",
  },
  {
    alvo: "indicadores",
    titulo: "Resumo",
    texto: `Quantos livros estão com você (até ${MAX_EXEMPLARES_SIMULTANEOS} ao mesmo tempo), quantas reservas aguardam retirada, o valor das multas em aberto e a sua situação: "Regular" ou "Bloqueado".`,
  },
  {
    alvo: "emprestimos",
    titulo: "Meus empréstimos em andamento",
    texto: `Os livros que estão com você, com a data de retirada, a data para devolver e quantas renovações já foram feitas. O prazo é de ${PRAZO_EMPRESTIMO_DIAS} dias, renovável até ${MAX_RENOVACOES} vezes no balcão. Cada dia de atraso gera multa de ${formatCurrency(MULTA_POR_DIA)} por livro.`,
  },
  {
    alvo: "reservas",
    titulo: "Meus livros reservados",
    texto: `A reserva fica guardada no balcão por ${PRAZO_RESERVA_DIAS} dias; depois disso, expira. Use "Cancelar" se não for mais buscar o livro. O botão "Reservar no catálogo" abre a Consulta Pública para reservar outra obra.`,
  },
  {
    alvo: "multas",
    titulo: "Minhas multas",
    texto: `Cada multa mostra o valor, o motivo e a situação. Se achar que ela não é justa, use "Justificar e pedir abono" e explique o motivo (pelo menos ${MIN_JUSTIFICATIVA} caracteres): a administração avalia e pode abonar ou manter a multa. As respostas aparecem logo abaixo da multa.`,
  },
  {
    alvo: "agendamentos",
    titulo: "Próximos agendamentos de mesa",
    texto:
      "As mesas de estudo (e do Espaço Kids) que você agendou, com a data e o turno. \"Veio da fila\" indica uma vaga que você ganhou pela fila de espera. O botão \"Agendar\" abre as Mesas de Estudo.",
  },
  {
    alvo: "avisos",
    titulo: "Avisos de prazo",
    texto: `Os avisos mais recentes sobre os seus empréstimos: lembrete a partir de ${DIAS_LEMBRETE} dias antes do vencimento, aviso no dia do vencimento e aviso de atraso.`,
  },
  {
    alvo: "historico",
    titulo: "Meu histórico de leitura",
    texto: "Todos os livros que você já pegou emprestado, inclusive os que ainda estão com você, com as datas e a situação de cada empréstimo.",
  },
]

export function MinhaAreaPage() {
  const {
    socioLogado,
    hoje,
    multas,
    agendamentos,
    mesas,
    notificacoes,
    tituloDoExemplar,
    debitos,
    historicoDoSocio,
    reservasDoSocio,
    cancelarReserva,
    registrarJustificativa,
  } = useStore()
  const executar = useAcao()
  const [justificando, setJustificando] = useState<Multa | null>(null)
  const [texto, setTexto] = useState("")

  // tutorial aberto pelo "?" da barra do topo
  useTutorialDaTela(PASSOS_TUTORIAL)

  if (!socioLogado) return null
  const socio = socioLogado

  // RN23 / RN28: só os dados do próprio sócio
  const historico = historicoDoSocio(socio.id) ?? []
  const ativos = historico.filter((e) => e.status === "ativo")
  const reservas = reservasDoSocio(socio.id) ?? []
  const reservasAtivas = reservas.filter((r) => r.status === "ativa")
  const minhasMultas = multas.filter((m) => m.socioId === socio.id).sort((a, b) => b.data.localeCompare(a.data))
  const d = debitos(socio.id)
  const bloqueado = d.atrasados.length > 0 || d.multasAbertas.length > 0
  const meusAgendamentos = agendamentos
    .filter((a) => a.socioId === socio.id && a.status === "confirmado" && a.data >= hoje)
    .sort((a, b) => a.data.localeCompare(b.data))
  const meusAvisos = notificacoes
    .filter((n) => n.socioId === socio.id)
    .sort((a, b) => b.data.localeCompare(a.data))
    .slice(0, 5)

  function enviarJustificativa() {
    if (!justificando) return
    executar(() => registrarJustificativa(justificando.id, texto), () => {
      setJustificando(null)
      setTexto("")
    })
  }

  return (
    <div className="space-y-5">
      <div data-tutorial="boas-vindas" className="w-fit">
        <h2 className="font-serif text-2xl font-semibold">Olá, {primeiroNome(socio.nome)}!</h2>
        <p className="text-sm text-muted-foreground">Acompanhe seus empréstimos, reservas e pendências.</p>
      </div>

      {!socio.email && (
        <Aviso tipo="alerta">
          Seu cadastro está sem e-mail, por isso você não recebe os avisos de prazo de devolução. Informe um e-mail no
          balcão de atendimento.
        </Aviso>
      )}

      {/* Pendências (RN11) */}
      {bloqueado && (
        <div data-tutorial="pendencias" className="flex items-start gap-3 rounded-xl border border-danger/40 bg-danger/10 p-4">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-danger" />
          <div className="text-sm">
            <p className="font-semibold text-danger">Você possui pendências</p>
            <p>
              {d.atrasados.length > 0 && (
                <>
                  {d.atrasados.length} devolução(ões) em atraso (multa acumulada de {formatCurrency(d.totalCorrente)} até
                  hoje).{" "}
                </>
              )}
              {d.multasAbertas.length > 0 && <>Multas em aberto: {formatCurrency(d.totalMultas)}. </>}
              <strong>Novos empréstimos e reservas estão bloqueados até a regularização.</strong>
            </p>
          </div>
        </div>
      )}

      <div data-tutorial="indicadores" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Indicador icone={<BookMarked className="h-5 w-5" />} rotulo="Empréstimos ativos" valor={`${ativos.length} / ${MAX_EXEMPLARES_SIMULTANEOS}`} />
        <Indicador icone={<BookmarkX className="h-5 w-5" />} rotulo="Reservas aguardando" valor={reservasAtivas.length} />
        <Indicador
          icone={<CircleDollarSign className="h-5 w-5" />}
          rotulo="Multas em aberto"
          valor={formatCurrency(d.totalMultas)}
          alerta={d.totalMultas > 0}
        />
        <Indicador
          icone={bloqueado ? <Ban className="h-5 w-5" /> : <CheckCircle2 className="h-5 w-5" />}
          rotulo="Situação"
          valor={bloqueado ? "Bloqueado" : "Regular"}
          alerta={bloqueado}
        />
      </div>

      {/* Empréstimos em andamento */}
      <Card data-tutorial="emprestimos">
        <CardHeader
          titulo="Meus empréstimos em andamento"
          descricao={`Prazo de 14 dias, renovável até ${MAX_RENOVACOES} vezes no balcão de atendimento.`}
          icone={<Clock className="h-5 w-5" />}
        />
        <div className="divide-y divide-border">
          {ativos.length === 0 && <Vazio>Nenhum empréstimo em andamento.</Vazio>}
          {ativos.map((emp) => {
            const corrente = multaCorrente(emp, hoje)
            return (
              <div key={emp.id} className="flex flex-col gap-2 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="font-medium">{tituloDoExemplar(emp.exemplarId)}</p>
                  <p className="text-sm text-muted-foreground">
                    Retirado em {formatDate(emp.dataEmprestimo)} · devolver até <strong>{formatDate(emp.dataPrevista)}</strong> ·
                    renovações {emp.renovacoes}/{MAX_RENOVACOES}
                  </p>
                  {corrente > 0 && (
                    <p className="text-sm text-danger">Multa acumulada até hoje: {formatCurrency(corrente)} (R$ 1,00/dia)</p>
                  )}
                </div>
                <SituacaoEmprestimo emp={emp} />
              </div>
            )
          })}
        </div>
      </Card>

      {/* Reservas (RF14) */}
      <Card data-tutorial="reservas">
        <CardHeader
          titulo="Meus livros reservados"
          descricao="A reserva fica guardada no balcão por 3 dias."
          icone={<BookMarked className="h-5 w-5" />}
          acao={
            <Button variante="outline" tamanho="sm" onClick={() => navegar("consulta")}>
              <Search className="h-4 w-4" /> Reservar no catálogo
            </Button>
          }
        />
        <div className="divide-y divide-border">
          {reservas.length === 0 && <Vazio>Você não possui reservas.</Vazio>}
          {reservas.slice(0, 8).map((r) => (
            <div key={r.id} className="flex flex-col gap-2 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-medium">{tituloDoExemplar(r.exemplarId)}</p>
                <p className="text-sm text-muted-foreground">
                  Reservado em {formatDate(r.dataReserva)}
                  {r.status === "ativa" && <> · retirar até {formatDate(r.expiraEm)}</>}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <BadgeReserva r={r} />
                {r.status === "ativa" && (
                  <Button variante="ghost" tamanho="sm" onClick={() => executar(() => cancelarReserva(r.id))}>
                    Cancelar
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Multas (RN07) */}
        <Card data-tutorial="multas">
          <CardHeader
            titulo="Minhas multas"
            descricao="Você pode enviar uma justificativa para pedir o abono de uma multa."
            icone={<CircleDollarSign className="h-5 w-5" />}
          />
          <div className="divide-y divide-border">
            {minhasMultas.length === 0 && <Vazio>Você não possui multas.</Vazio>}
            {minhasMultas.map((m) => (
              <div key={m.id} className="space-y-3 p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">
                      {formatCurrency(m.valor)} · {descricaoMulta(m)}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {tituloDoExemplar(historico.find((e) => e.id === m.emprestimoId)?.exemplarId ?? "")} ·{" "}
                      {formatDate(m.data)}
                    </p>
                  </div>
                  <BadgeMulta m={m} />
                </div>
                <HistoricoMulta m={m} />
                {m.status === "pendente" && (
                  <Button
                    variante="outline"
                    tamanho="sm"
                    onClick={() => {
                      setJustificando(m)
                      setTexto("")
                    }}
                  >
                    <MessageSquareText className="h-4 w-4" />
                    {m.pareceres.length > 0 ? "Enviar nova justificativa" : "Justificar e pedir abono"}
                  </Button>
                )}
              </div>
            ))}
          </div>
        </Card>

        <div className="space-y-5">
          {/* Agendamentos */}
          <Card data-tutorial="agendamentos">
            <CardHeader
              titulo="Próximos agendamentos de mesa"
              icone={<CalendarClock className="h-5 w-5" />}
              acao={
                <Button variante="outline" tamanho="sm" onClick={() => navegar("mesas")}>
                  Agendar
                </Button>
              }
            />
            <div className="divide-y divide-border">
              {meusAgendamentos.length === 0 && <Vazio>Nenhum agendamento futuro.</Vazio>}
              {meusAgendamentos.map((a) => (
                <div key={a.id} className="flex items-center justify-between gap-2 p-5">
                  <div>
                    <p className="font-medium">
                      {mesas.find((m) => m.id === a.mesaId)?.nome}
                      {a.crianca && ` · para ${a.crianca.nome}`}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {formatDate(a.data)} · {labelTurno[a.turno]} ({horarioTurno[a.turno]})
                    </p>
                    {a.crianca && <p className="text-sm text-muted-foreground">Para {a.crianca.nome}, sob sua responsabilidade</p>}
                  </div>
                  {a.crianca && <Badge className="bg-accent/15 text-accent">Espaço Kids</Badge>}
                  {a.origem === "fila" && <Badge className="bg-success/15 text-success">Veio da fila</Badge>}
                </div>
              ))}
            </div>
          </Card>

          {/* Avisos de prazo no sistema (RF05) */}
          <Card data-tutorial="avisos">
            <CardHeader titulo="Avisos de prazo" icone={<Mail className="h-5 w-5" />} />
            <div className="divide-y divide-border">
              {meusAvisos.length === 0 && <Vazio>Nenhum aviso recente.</Vazio>}
              {meusAvisos.map((n) => (
                <div key={n.id} className="space-y-1 p-5">
                  <p className="text-sm font-medium">{n.assunto}</p>
                  <p className="text-sm text-muted-foreground text-pretty">{n.corpo}</p>
                  <p className="text-xs text-muted-foreground">{formatDateTime(n.data)}</p>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      {/* Histórico de leitura (RF04) */}
      <Card data-tutorial="historico">
        <CardHeader
          titulo="Meu histórico de leitura"
          descricao="Empréstimos passados e em andamento."
          icone={<History className="h-5 w-5" />}
        />
        <TabelaHistorico emprestimos={historico} />
      </Card>

      <Modal aberto={!!justificando} onFechar={() => setJustificando(null)} titulo="Justificar multa">
        {justificando && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Multa de <strong className="text-foreground">{formatCurrency(justificando.valor)}</strong> ({descricaoMulta(justificando).toLowerCase()}).
              Explique o motivo com detalhes. A administração da biblioteca vai avaliar e pode abonar a multa ou mantê-la.
            </p>
            <Campo rotulo="Justificativa" dica={`${texto.trim().length}/${MIN_JUSTIFICATIVA} caracteres mínimos`}>
              {(id) => <Textarea id={id} rows={5} value={texto} onChange={(e) => setTexto(e.target.value)} />}
            </Campo>
            <Rodape>
              <Button variante="outline" onClick={() => setJustificando(null)}>
                Cancelar
              </Button>
              <Button onClick={enviarJustificativa}>Enviar justificativa</Button>
            </Rodape>
          </div>
        )}
      </Modal>
    </div>
  )
}
