import { useMemo, useState } from "react"
import { CalendarClock, Clock, Users, ListOrdered, X, UserRound, Baby, CheckCircle2, ClipboardCheck, UserX } from "lucide-react"
import { useStore, type ResultadoAgendamento } from "@/lib/store"
import { Abas, Aviso, Badge, Button, Campo, Card, CardHeader, Confirmar, Input, Select, Vazio, useAcao } from "@/components/ui"
import {
  IDADE_MAXIMA_KIDS,
  IDADE_MINIMA_RESPONSAVEL_KIDS,
  IDADE_MINIMA_SOCIO,
  TOLERANCIA_USO_MINUTOS,
  corSituacaoAgendamento,
  horarioTurno,
  labelEspaco,
  labelSituacaoAgendamento,
  labelTurno,
} from "@/lib/constants"
import {
  agendamentosDoTurno,
  destinoDaVaga,
  espacoDaFila,
  espacoDoAgendamento,
  filaDoTurno,
  mesasDoEspaco,
  prazoConfirmacaoUso,
  situacaoAgendamento,
  turnoEncerrado,
  validarResponsavelKids,
} from "@/lib/regras"
import { navegar } from "@/lib/navigation"
import { useTutorialDaTela, type PassoTutorial } from "@/components/tutorial"
import { addDays, cn, formatCpf, formatDate, formatHora, idade, mascararCpf, primeiroNome } from "@/lib/utils"
import type { Agendamento, CriancaKids, EspacoMesa, Turno } from "@/lib/types"

const TURNOS: Turno[] = ["manha", "tarde", "noite"]

const criancaVazia = (): CriancaKids => ({ nome: "", cpf: "", dataNascimento: "" })

// Passos do tutorial, na ordem da tela. Os que não estão visíveis (ex.: dados da criança
// fora do Espaço Kids) são pulados pelo próprio tutorial.
function passosDoTutorial(ehAdmin: boolean, kids: boolean): PassoTutorial[] {
  const turnos = TURNOS.map((t) => `${labelTurno[t].toLowerCase()} (${horarioTurno[t]})`).join(", ")
  return [
    {
      alvo: "espacos",
      titulo: "Escolha o espaço",
      texto: `"${labelEspaco.estudo}" são as mesas para estudar e ler na biblioteca. O "${labelEspaco.kids}" tem mesas para crianças de até ${IDADE_MAXIMA_KIDS} anos, agendadas por um responsável. A tela inteira muda conforme o espaço escolhido.`,
    },
    {
      alvo: "data",
      titulo: "Data",
      texto: "Escolha o dia do agendamento, de hoje até 30 dias à frente. A grade de turnos logo abaixo mostra as mesas daquele dia.",
    },
    {
      alvo: "regras",
      titulo: ehAdmin ? "Sócio-leitor" : "Regras do agendamento",
      texto: ehAdmin
        ? `Escolha para quem é o agendamento.${kids ? ` No ${labelEspaco.kids}, só sócios com ${IDADE_MINIMA_RESPONSAVEL_KIDS} anos ou mais podem ser responsáveis; os demais aparecem desabilitados.` : ""}`
        : kids
          ? `Cada criança pode usar 1 turno por dia. Só quem tem ${IDADE_MINIMA_RESPONSAVEL_KIDS} anos ou mais pode ser responsável e agendar o ${labelEspaco.kids}.`
          : "Cada sócio-leitor pode agendar 1 turno por dia. Se todas as mesas estiverem ocupadas, dá para entrar na fila de espera.",
    },
    {
      alvo: "tolerancia",
      titulo: "Confirmação de uso",
      texto: `Ao chegar, ${ehAdmin ? "o sócio-leitor (ou a criança) confirma" : "confirme"} o uso no balcão. Sem confirmação em até ${TOLERANCIA_USO_MINUTOS} minutos do início do turno, a mesa é liberada para o primeiro da fila de espera.`,
    },
    {
      alvo: "crianca",
      titulo: "Dados da criança",
      texto: `Informe o nome completo, o CPF e a data de nascimento da criança, que precisa ter até ${IDADE_MAXIMA_KIDS} anos. Ela não tem cadastro próprio: fica vinculada ${ehAdmin ? "ao sócio-leitor responsável" : "a você, como responsável"}. Esses dados só aparecem para o responsável e para a administração.`,
    },
    {
      alvo: "turno",
      titulo: "Turnos e mesas",
      texto: `Cada cartão é um turno: ${turnos}. O selo mostra quantas mesas estão livres, "Lotado" ou "Encerrado" (turno que já passou). Clique em "Agendar" ao lado de uma mesa livre para reservá-la. ${ehAdmin ? "Nas mesas ocupadas aparece quem agendou" : "Nas ocupadas aparece \"Ocupada\" (ou o seu nome, quando a mesa é sua)"}, e o sinal verde indica que o uso já foi confirmado. Com o turno lotado, aparece o botão "Entrar na fila de espera".`,
    },
    {
      alvo: "agendamentos",
      titulo: ehAdmin ? "Agendamentos do dia" : "Meus agendamentos",
      texto: ehAdmin
        ? "Lista os agendamentos da data escolhida. Use \"Confirmar uso\" quando a pessoa chegar, \"Não compareceu\" quando a tolerância terminar sem confirmação e \"Cancelar\" para liberar a mesa. \"Acompanhar por turno\" abre o acompanhamento completo."
        : "Lista os seus próximos agendamentos, com o prazo para confirmar o uso no dia. Use \"Cancelar\" se não puder ir: a mesa é liberada e repassada ao primeiro da fila de espera.",
    },
    {
      alvo: "filas",
      titulo: ehAdmin ? "Fila de espera do dia" : "Minhas posições na fila",
      texto: `Mostra ${ehAdmin ? "quem está na fila de espera na data escolhida" : "em que posição você está em cada fila de espera"}. Quando uma mesa é liberada, o primeiro da fila é contemplado automaticamente e o agendamento aparece em "${ehAdmin ? "Agendamentos" : "Meus agendamentos"}". Use "Desistir" para sair da fila.`,
    },
  ]
}

export function MesasPage() {
  const store = useStore()
  const {
    socios,
    perfil,
    socioLogado,
    hoje,
    agendamentos,
    fila,
    agendarMesa,
    entrarNaFila,
    agendarKids,
    entrarNaFilaKids,
    confirmarUso,
    registrarNaoComparecimento,
    cancelarAgendamento,
    desistirDaFila,
    getSocio,
  } = store
  const executar = useAcao()
  const ehAdmin = perfil === "admin"

  const [espaco, setEspaco] = useState<EspacoMesa>("estudo")
  const [data, setData] = useState(hoje)
  const [socioSel, setSocioSel] = useState("")
  const [crianca, setCrianca] = useState<CriancaKids>(criancaVazia)
  const [erroCrianca, setErroCrianca] = useState<{ campo: keyof CriancaKids; mensagem: string } | null>(null)
  const [cancelando, setCancelando] = useState<Agendamento | null>(null)
  const [ofertaFila, setOfertaFila] = useState<{ turno: Turno; espaco: EspacoMesa } | null>(null)

  const horaAtual = new Date().getHours()
  const socioId = ehAdmin ? socioSel : socioLogado?.id ?? ""
  const kids = espaco === "kids"
  // US29: o sócio-leitor com menos de 18 anos não pode ser responsável no Espaço Kids
  const recusaResponsavel = kids && !ehAdmin && socioLogado ? validarResponsavelKids(socioLogado, data) : null
  const mesasEspaco = mesasDoEspaco(store, espaco)

  // tutorial aberto pelo "?" da barra do topo (acompanha o espaço escolhido)
  useTutorialDaTela(passosDoTutorial(ehAdmin, kids))

  // A grade reflete a data e o espaço escolhidos
  const grade = useMemo(
    () =>
      TURNOS.map((turno) => ({
        turno,
        encerrado: turnoEncerrado(data, turno, hoje, horaAtual),
        ocupacao: agendamentosDoTurno(store, data, turno, espaco),
        fila: filaDoTurno(store, data, turno, espaco),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, espaco, agendamentos, fila, hoje, horaAtual],
  )

  const setCampoCrianca = (k: keyof CriancaKids, v: string) => {
    setCrianca({ ...crianca, [k]: v })
    if (erroCrianca?.campo === k) setErroCrianca(null)
  }

  function agendar(turno: Turno, mesaId?: string) {
    if (!socioId) return executar({ ok: false, mensagem: "Selecione o sócio-leitor." })
    return executar(async () => {
      const r = kids ? await agendarKids(socioId, data, turno, crianca, mesaId) : await agendarMesa(socioId, data, turno, mesaId)
      setErroCrianca(r.campo ? { campo: r.campo, mensagem: r.mensagem } : null)
      setOfertaFila(!r.ok && r.ofereceFila ? { turno, espaco } : null)
      return r
    })
  }

  function entrar(turno: Turno, esp: EspacoMesa) {
    if (!socioId) return executar({ ok: false, mensagem: "Selecione o sócio-leitor." })
    return executar(async () => {
      const r: ResultadoAgendamento =
        esp === "kids" ? await entrarNaFilaKids(socioId, data, turno, crianca) : await entrarNaFila(socioId, data, turno)
      if (r.campo) setErroCrianca({ campo: r.campo, mensagem: r.mensagem })
      if (r.ok) setOfertaFila(null)
      return r
    })
  }

  const nomeSocio = (id: string) => {
    const s = getSocio(id)
    if (!s) return "-"
    return ehAdmin || id === socioLogado?.id ? s.nome : "Reservado"
  }

  const nomeMesa = (id: string) => store.mesas.find((m) => m.id === id)?.nome ?? "Mesa"
  const nomeDaVaga = (a: Agendamento) => (a.crianca ? a.crianca.nome : nomeSocio(a.socioId))

  // RNF06: os dados da criança só aparecem para o responsável e para a administração
  const podeVer = (a: { socioId: string }) => ehAdmin || a.socioId === socioLogado?.id

  // Lista do sócio: seus agendamentos (inclusive o não comparecimento, US30) e posições na
  // fila; o administrador vê os da data escolhida
  const agora = new Date()
  const meusAgendamentos = agendamentos
    .filter(
      (a) =>
        (a.status === "confirmado" || a.status === "nao_compareceu") &&
        (ehAdmin ? a.data === data : a.data >= hoje && a.socioId === socioLogado?.id),
    )
    .sort((a, b) => a.data.localeCompare(b.data) || TURNOS.indexOf(a.turno) - TURNOS.indexOf(b.turno))
  const minhasFilas = fila
    .filter((f) => f.status === "aguardando" && (ehAdmin ? f.data === data : f.socioId === socioLogado?.id))
    .sort((a, b) => a.data.localeCompare(b.data) || a.criadoEm.localeCompare(b.criadoEm))

  return (
    <div className="space-y-5">
      <div data-tutorial="espacos">
        <Abas
          abas={[
            { id: "estudo", rotulo: labelEspaco.estudo },
            { id: "kids", rotulo: labelEspaco.kids },
          ]}
          ativa={espaco}
          onChange={(id) => {
            setEspaco(id)
            setOfertaFila(null)
            setErroCrianca(null)
          }}
        />
      </div>

      <Card className="p-5">
        <div className="grid gap-3 md:grid-cols-[auto_1fr] md:items-end">
          <div data-tutorial="data">
            <Campo rotulo="Data">
              {(id) => (
                <Input
                  id={id}
                  type="date"
                  min={hoje}
                  max={addDays(hoje, 30)}
                  value={data}
                  onChange={(e) => setData(e.target.value || hoje)}
                  className="md:w-48"
                />
              )}
            </Campo>
          </div>
          <div data-tutorial="regras">
            {ehAdmin ? (
              <Campo rotulo={kids ? "Sócio-leitor responsável" : "Agendar para o sócio-leitor"}>
                {(id) => (
                  <Select id={id} value={socioSel} onChange={(e) => setSocioSel(e.target.value)}>
                    <option value="">Selecione...</option>
                    {socios
                      .filter((s) => s.ativo)
                      .map((s) => {
                        // US29: no Espaço Kids, só responsáveis de 18 anos ou mais
                        const recusado = kids && !!validarResponsavelKids(s, data)
                        return (
                          <option key={s.id} value={s.id} disabled={recusado}>
                            {s.nome}
                            {recusado &&
                              (s.dataNascimento
                                ? ` (menor de ${IDADE_MINIMA_RESPONSAVEL_KIDS} anos)`
                                : " (sem data de nascimento)")}
                          </option>
                        )
                      })}
                  </Select>
                )}
              </Campo>
            ) : kids ? (
              recusaResponsavel ? (
                <Aviso tipo="alerta">{recusaResponsavel}</Aviso>
              ) : (
                <p className="text-sm text-muted-foreground text-pretty">
                  Agende uma mesa do Espaço Kids para uma criança de até {IDADE_MAXIMA_KIDS} anos sob a sua responsabilidade.
                  Cada criança pode usar <strong>1 turno por dia</strong>.
                </p>
              )
            ) : (
              <p className="text-sm text-muted-foreground text-pretty">
                Escolha a data e o turno. Cada sócio-leitor pode agendar <strong>1 turno por dia</strong>. Se todas as
                mesas estiverem ocupadas, você pode entrar na fila de espera.
              </p>
            )}
          </div>
        </div>
        <p data-tutorial="tolerancia" className="mt-3 text-xs text-muted-foreground text-pretty">
          O uso é confirmado no balcão. Sem confirmação em até {TOLERANCIA_USO_MINUTOS} minutos do início do turno, a vaga é
          liberada para a fila de espera.
        </p>
      </Card>

      {kids && !recusaResponsavel && (
        <Card data-tutorial="crianca">
          <CardHeader
            titulo="Dados da criança"
            descricao={`A criança não tem cadastro: ela fica vinculada ${ehAdmin ? "ao sócio-leitor responsável" : "a você como responsável"}.`}
            icone={<Baby className="h-5 w-5" />}
          />
          <div className="space-y-4 p-5">
            <div className="grid gap-3 sm:grid-cols-[2fr_1fr_1fr]">
              <Campo rotulo="Nome completo da criança" erro={erroCrianca?.campo === "nome" ? erroCrianca.mensagem : null}>
                {(id) => (
                  <Input
                    id={id}
                    autoComplete="off"
                    value={crianca.nome}
                    aria-invalid={erroCrianca?.campo === "nome" || undefined}
                    onChange={(e) => setCampoCrianca("nome", e.target.value)}
                  />
                )}
              </Campo>
              <Campo rotulo="CPF da criança" erro={erroCrianca?.campo === "cpf" ? erroCrianca.mensagem : null}>
                {(id) => (
                  <Input
                    id={id}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="000.000.000-00"
                    value={crianca.cpf}
                    aria-invalid={erroCrianca?.campo === "cpf" || undefined}
                    onChange={(e) => setCampoCrianca("cpf", formatCpf(e.target.value))}
                  />
                )}
              </Campo>
              <Campo
                rotulo="Data de nascimento"
                erro={erroCrianca?.campo === "dataNascimento" ? erroCrianca.mensagem : null}
              >
                {(id) => (
                  <Input
                    id={id}
                    type="date"
                    max={hoje}
                    value={crianca.dataNascimento}
                    aria-invalid={erroCrianca?.campo === "dataNascimento" || undefined}
                    onChange={(e) => setCampoCrianca("dataNascimento", e.target.value)}
                  />
                )}
              </Campo>
            </div>
            <Aviso>
              O Espaço Kids é só para crianças de até {IDADE_MAXIMA_KIDS} anos. A partir dos {IDADE_MINIMA_SOCIO} anos, ela pode
              criar a própria conta de sócio-leitor e pegar livros emprestados, mas só pode ser responsável e agendar o Espaço
              Kids para uma criança a partir dos {IDADE_MINIMA_RESPONSAVEL_KIDS} anos.
            </Aviso>
          </div>
        </Card>
      )}

      {/* Grade da data escolhida */}
      <div className="grid gap-4 md:grid-cols-3">
        {grade.map(({ turno, encerrado, ocupacao, fila: filaTurno }, i) => {
          const livres = mesasEspaco.length - ocupacao.length
          const minhaPosicao = filaTurno.findIndex((f) => f.socioId === socioId)
          return (
            // o tutorial explica o primeiro turno da grade
            <Card
              key={turno}
              data-tutorial={i === 0 ? "turno" : undefined}
              className={cn("flex flex-col", encerrado && "opacity-60")}
            >
              <div className="flex items-center justify-between gap-2 border-b border-border p-4">
                <div className="flex items-center gap-2">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Clock className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="font-serif font-semibold">{labelTurno[turno]}</p>
                    <p className="text-xs text-muted-foreground">{horarioTurno[turno]}</p>
                  </div>
                </div>
                <Badge className={encerrado ? "bg-muted text-muted-foreground" : livres > 0 ? "bg-success/15 text-success" : "bg-danger/15 text-danger"}>
                  {encerrado ? "Encerrado" : livres > 0 ? `${livres} livre(s)` : "Lotado"}
                </Badge>
              </div>
              <ul className="flex-1 space-y-1.5 p-4">
                {mesasEspaco.map((mesa) => {
                  const ag = ocupacao.find((a) => a.mesaId === mesa.id)
                  return (
                    <li key={mesa.id} className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-1.5 text-sm">
                      <span>
                        {mesa.nome}
                        <span className="ml-1 text-xs text-muted-foreground">· {mesa.local}</span>
                      </span>
                      {ag ? (
                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                          {ag.usoConfirmadoEm && <CheckCircle2 className="h-3 w-3 text-success" aria-label="Em uso" />}
                          <UserRound className="h-3 w-3" />
                          {!podeVer(ag)
                            ? "Ocupada"
                            : ag.crianca
                              ? primeiroNome(ag.crianca.nome)
                              : primeiroNome(nomeSocio(ag.socioId))}
                        </span>
                      ) : encerrado ? (
                        <span className="text-xs text-muted-foreground">-</span>
                      ) : (
                        <Button tamanho="sm" variante="ghost" className="h-7 text-primary" onClick={() => agendar(turno, mesa.id)}>
                          Agendar
                        </Button>
                      )}
                    </li>
                  )
                })}
              </ul>
              {!encerrado && (
                <div className="space-y-2 border-t border-border p-4">
                  {filaTurno.length > 0 && (
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <ListOrdered className="h-3.5 w-3.5" /> {filaTurno.length} pessoa(s) na fila de espera
                      {minhaPosicao >= 0 && ` · posição ${minhaPosicao + 1}`}
                    </p>
                  )}
                  {livres === 0 && (kids || minhaPosicao < 0) && (
                    <Button variante="outline" tamanho="sm" className="w-full" onClick={() => entrar(turno, espaco)}>
                      <Users className="h-4 w-4" /> Entrar na fila de espera
                    </Button>
                  )}
                </div>
              )}
            </Card>
          )
        })}
      </div>

      {ofertaFila && ofertaFila.espaco === espaco && (
        <Aviso tipo="alerta">
          Todas as mesas {ofertaFila.espaco === "kids" ? "do Espaço Kids " : ""}estão ocupadas no turno da{" "}
          {labelTurno[ofertaFila.turno].toLowerCase()}.{" "}
          <button className="font-medium text-primary underline" onClick={() => entrar(ofertaFila.turno, ofertaFila.espaco)}>
            Entrar na fila de espera
          </button>
        </Aviso>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card data-tutorial="agendamentos">
          <CardHeader
            titulo={ehAdmin ? `Agendamentos de ${formatDate(data)}` : "Meus agendamentos"}
            descricao={ehAdmin ? "Confirme o uso quando o sócio-leitor (ou a criança) chegar ao espaço." : undefined}
            icone={<CalendarClock className="h-5 w-5" />}
            acao={
              ehAdmin && (
                <Button variante="outline" tamanho="sm" onClick={() => navegar("acompanhamento")}>
                  <ClipboardCheck className="h-4 w-4" /> Acompanhar por turno
                </Button>
              )
            }
          />
          <div className="divide-y divide-border">
            {meusAgendamentos.length === 0 && <Vazio>Nenhum agendamento.</Vazio>}
            {meusAgendamentos.map((a) => {
              const encerradoAg = turnoEncerrado(a.data, a.turno, hoje, horaAtual)
              const ativo = a.status === "confirmado"
              const situacao = situacaoAgendamento(a, agora)
              const aguardandoUso = a.data === hoje && (situacao === "agendado" || situacao === "aguardando_uso")
              const destino = situacao === "nao_compareceu" ? destinoDaVaga(store, a) : null
              const ehKids = espacoDoAgendamento(store, a) === "kids"
              return (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 p-4">
                  {/* o texto ocupa a sobra; sem 18rem livres, os botões descem para a linha de baixo */}
                  <div className="min-w-0 flex-1 basis-72 space-y-0.5">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {nomeMesa(a.mesaId)} · {labelTurno[a.turno]}
                      {ehKids && <Badge className="bg-accent/15 text-accent">Espaço Kids</Badge>}
                      {situacao !== "agendado" && (
                        <Badge className={corSituacaoAgendamento[situacao]}>{labelSituacaoAgendamento[situacao]}</Badge>
                      )}
                    </p>
                    {a.crianca && podeVer(a) && (
                      <p className="text-sm">
                        Criança: {a.crianca.nome}
                        {a.crianca.cpf && (
                          <>
                            {" "}
                            <span className="whitespace-nowrap text-muted-foreground">
                              · CPF {mascararCpf(a.crianca.cpf)} · {idade(a.crianca.dataNascimento, a.data)} anos
                            </span>
                          </>
                        )}
                      </p>
                    )}
                    <p className="text-sm text-muted-foreground">
                      {ehAdmin ? `${a.crianca ? "Responsável: " : ""}${nomeSocio(a.socioId)} · ` : a.crianca ? "Responsável: você · " : ""}
                      {formatDate(a.data)}
                      {a.origem === "fila" && " · contemplado pela fila"}
                    </p>
                    {aguardandoUso && (
                      <p className="text-xs text-warning-foreground">
                        Confirmar o uso até {formatHora(prazoConfirmacaoUso(a))}, senão a vaga é liberada.
                      </p>
                    )}
                    {situacao === "prazo_esgotado" && (
                      <p className="text-xs text-danger">
                        A tolerância terminou às {formatHora(prazoConfirmacaoUso(a))}: a vaga será liberada.
                      </p>
                    )}
                    {destino && (
                      <p className="text-xs text-muted-foreground">
                        {destino.tipo === "fila"
                          ? `Sem confirmação de uso: a vaga foi transferida${ehAdmin ? ` para ${nomeDaVaga(destino.agendamento)}` : ""}, da fila de espera.`
                          : destino.tipo === "direto"
                            ? "Sem confirmação de uso: a vaga foi liberada e já foi agendada de novo."
                            : "Sem confirmação de uso: a vaga foi liberada para novo agendamento."}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-1">
                    {ehAdmin && aguardandoUso && (
                      <Button variante="success" tamanho="sm" onClick={() => executar(() => confirmarUso(a.id))}>
                        <CheckCircle2 className="h-4 w-4" /> Confirmar uso
                      </Button>
                    )}
                    {ehAdmin && situacao === "prazo_esgotado" && (
                      <Button variante="danger" tamanho="sm" onClick={() => executar(() => registrarNaoComparecimento(a.id))}>
                        <UserX className="h-4 w-4" /> Não compareceu
                      </Button>
                    )}
                    {ativo && !encerradoAg && (
                      <Button variante="ghost" tamanho="sm" onClick={() => setCancelando(a)}>
                        <X className="h-4 w-4" /> Cancelar
                      </Button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </Card>

        <Card data-tutorial="filas">
          <CardHeader
            titulo={ehAdmin ? `Fila de espera de ${formatDate(data)}` : "Minhas posições na fila"}
            descricao="Quando uma mesa é liberada, o primeiro da fila é contemplado automaticamente."
            icone={<ListOrdered className="h-5 w-5" />}
          />
          <div className="divide-y divide-border">
            {minhasFilas.length === 0 && <Vazio>Nenhuma entrada na fila.</Vazio>}
            {minhasFilas.map((f) => {
              const esp = espacoDaFila(f)
              const posicao = filaDoTurno(store, f.data, f.turno, esp).findIndex((x) => x.id === f.id) + 1
              const onde = esp === "kids" ? `${labelEspaco.kids} · ` : ""
              return (
                <div key={f.id} className="flex items-center justify-between gap-2 p-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-warning/25 text-sm font-semibold text-warning-foreground">
                      {posicao}º
                    </span>
                    <div>
                      <p className="font-medium">
                        {ehAdmin ? nomeSocio(f.socioId) : `${onde}${labelTurno[f.turno]} · ${formatDate(f.data)}`}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {ehAdmin ? `${onde}${labelTurno[f.turno]} · ` : ""}
                        {f.crianca ? `para ${f.crianca.nome}` : "aguardando mesa"}
                      </p>
                    </div>
                  </div>
                  <Button variante="ghost" tamanho="sm" onClick={() => executar(() => desistirDaFila(f.id))}>
                    Desistir
                  </Button>
                </div>
              )
            })}
          </div>
        </Card>
      </div>

      <Confirmar
        aberto={!!cancelando}
        titulo="Cancelar agendamento"
        mensagem="A mesa será liberada e, se houver fila de espera, repassada ao primeiro da fila."
        rotuloConfirmar="Cancelar agendamento"
        perigo
        onCancelar={() => setCancelando(null)}
        onConfirmar={() => cancelando && executar(() => cancelarAgendamento(cancelando.id), () => setCancelando(null))}
      />
    </div>
  )
}
