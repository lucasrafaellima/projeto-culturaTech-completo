import { useEffect, useMemo, useRef, useState } from "react"
import {
  FileText,
  Upload,
  Eye,
  Trash2,
  FolderPlus,
  Folder,
  BookOpen,
  Loader2,
  Search,
  Pencil,
} from "lucide-react"
import { useStore } from "@/lib/store"
import {
  Aviso,
  Badge,
  Button,
  Campo,
  Card,
  CardHeader,
  Confirmar,
  Input,
  Modal,
  Rodape,
  Select,
  Textarea,
  useAcao,
  useToast,
} from "@/components/ui"
import { ImagemArmazenada, VisualizadorPdf } from "@/components/arquivos"
import { armazenarImagem, armazenarPdf, removerArquivos } from "@/lib/arquivos"
import {
  ACCEPT_IMAGEM,
  LIMITE_IMAGEM_ORIGINAL_MB,
  LIMITE_PDF_MB,
  categoriaEmprestavel,
  imagemValida,
  labelCategoria,
  pdfValido,
} from "@/lib/constants"
import { navegar } from "@/lib/navigation"
import { formatBytes, formatDate, normalizar } from "@/lib/utils"
import { useTutorialDaTela, type PassoTutorial } from "@/components/tutorial"
import type { ArquivoDigital, FormatoArquivo, PastaHistorica, VinculoArquivo } from "@/lib/types"

// Passos do tutorial, na ordem da tela. Os que não estão visíveis (ex.: botões só do
// administrador, pastas quando não há nenhuma) são pulados pelo próprio tutorial.
function passosDoTutorial(ehAdmin: boolean): PassoTutorial[] {
  return [
    {
      alvo: "apresentacao",
      titulo: "Boas-vindas ao Repositório Digital",
      texto:
        "Aqui ficam as digitalizações de obras raras e as pastas com recortes históricos. Elas podem ser lidas pela internet, sem manusear o original, e qualquer pessoa pode acessar, mesmo sem entrar no sistema.",
    },
    {
      alvo: "nova-pasta",
      titulo: "Nova pasta",
      texto:
        "Cria uma pasta de recortes históricos, com nome e descrição, para agrupar documentos que não pertencem a uma obra do acervo.",
    },
    {
      alvo: "anexar",
      titulo: "Anexar arquivo",
      texto: `Envia um PDF (até ${LIMITE_PDF_MB} MB depois da compressão) ou uma imagem WEBP, JPG ou PNG (até ${LIMITE_IMAGEM_ORIGINAL_MB} MB). Todo arquivo precisa ser vinculado a uma obra do acervo ou a uma pasta, e é comprimido antes de ser armazenado.`,
    },
    {
      alvo: "busca",
      titulo: "Buscar no repositório",
      texto:
        "Digite uma palavra para encontrar arquivos pelo título, pela descrição ou pelo nome da obra ou da pasta a que estão ligados. Acentos e letras maiúsculas não fazem diferença.",
    },
    {
      alvo: "filtro",
      titulo: "Filtrar arquivos",
      texto:
        "Mostra todos os arquivos, só as digitalizações de obras do acervo ou só os arquivos de uma pasta. Escolha \"Todos os arquivos\" para ver tudo de novo.",
    },
    {
      alvo: "pastas",
      titulo: "Pastas de recortes",
      texto:
        "Cada pasta mostra o nome, a descrição e quantos arquivos tem. Clique em uma pasta para ver só os arquivos dela." +
        (ehAdmin ? " Os botões ao lado editam ou excluem a pasta." : ""),
    },
    {
      alvo: "arquivo",
      titulo: "Cartão do arquivo",
      texto:
        "Mostra a prévia, o título, o tipo (PDF ou imagem), a obra ou pasta a que o arquivo pertence e a descrição. Clique na prévia para abrir o arquivo." +
        (ehAdmin ? " Você também vê o tamanho original e o tamanho armazenado depois da compressão." : ""),
    },
    {
      alvo: "visualizar",
      titulo: "Visualizar",
      texto:
        "Abre o arquivo na própria página: o PDF pode ser lido e a imagem, ampliada. Quando o arquivo é de uma obra rara, de exemplar único ou de cordel, que não podem ser emprestados, a leitura digital substitui o manuseio do original; o link \"Ver no catálogo\" leva à ficha da obra." +
        (ehAdmin ? " O botão \"Remover\" tira o arquivo do repositório." : ""),
    },
  ]
}

export function RepositorioPage({ arquivoInicial }: { arquivoInicial: string | null }) {
  const { arquivos, pastas, livros, perfil, getLivro, adicionarArquivo, excluirArquivo, salvarPasta, excluirPasta } =
    useStore()
  const executar = useAcao()
  const ehAdmin = perfil === "admin"

  const [busca, setBusca] = useState("")
  const [filtroVinculo, setFiltroVinculo] = useState("todos")
  const [visualizando, setVisualizando] = useState<string | null>(arquivoInicial)
  const [modalUpload, setModalUpload] = useState(false)
  const [pastaEdit, setPastaEdit] = useState<{ id?: string; nome: string; descricao: string } | null>(null)
  const [excluindo, setExcluindo] = useState<ArquivoDigital | null>(null)
  const [excluindoPasta, setExcluindoPasta] = useState<PastaHistorica | null>(null)

  useEffect(() => setVisualizando(arquivoInicial), [arquivoInicial])

  // tutorial aberto pelo "?" da barra do topo
  useTutorialDaTela(passosDoTutorial(ehAdmin))

  const nomeVinculo = (v: VinculoArquivo) =>
    v.tipo === "livro" ? getLivro(v.livroId)?.titulo ?? "Obra removida" : pastas.find((p) => p.id === v.pastaId)?.nome ?? "Pasta removida"

  const filtrados = useMemo(() => {
    const t = normalizar(busca)
    return arquivos
      .filter((a) => {
        const casaBusca = !t || normalizar(`${a.titulo} ${a.descricao ?? ""} ${nomeVinculo(a.vinculo)}`).includes(t)
        const chave = a.vinculo.tipo === "livro" ? `livro:${a.vinculo.livroId}` : `pasta:${a.vinculo.pastaId}`
        const casaVinculo =
          filtroVinculo === "todos" ||
          (filtroVinculo === "livros" && a.vinculo.tipo === "livro") ||
          filtroVinculo === chave
        return casaBusca && casaVinculo
      })
      .sort((a, b) => b.dataUpload.localeCompare(a.dataUpload))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arquivos, busca, filtroVinculo, pastas, livros])

  const atual = arquivos.find((a) => a.id === visualizando) ?? null
  const economia = arquivos.reduce((acc, a) => acc + Math.max(0, a.tamanhoOriginal - a.tamanhoArmazenado), 0)

  function fecharVisualizador() {
    setVisualizando(null)
    if (arquivoInicial) navegar("repositorio")
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <p data-tutorial="apresentacao" className="max-w-2xl text-sm text-muted-foreground text-pretty">
          Digitalizações de obras raras e de pastas com recortes históricos, para consulta sem manuseio do original.
          {ehAdmin && economia > 0 && ` A compressão já economizou ${formatBytes(economia)} de armazenamento.`}
        </p>
        {ehAdmin && (
          <div className="flex gap-2">
            <Button data-tutorial="nova-pasta" variante="outline" onClick={() => setPastaEdit({ nome: "", descricao: "" })}>
              <FolderPlus className="h-4 w-4" /> Nova pasta
            </Button>
            <Button data-tutorial="anexar" onClick={() => setModalUpload(true)}>
              <Upload className="h-4 w-4" /> Anexar arquivo
            </Button>
          </div>
        )}
      </div>

      <Card className="grid gap-3 p-4 md:grid-cols-[1fr_auto]">
        <div data-tutorial="busca" className="relative">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            aria-label="Buscar no repositório"
            placeholder="Buscar por título, descrição, obra ou pasta..."
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
        <Select data-tutorial="filtro" aria-label="Filtrar por vínculo" value={filtroVinculo} onChange={(e) => setFiltroVinculo(e.target.value)} className="md:w-72">
          <option value="todos">Todos os arquivos</option>
          <option value="livros">Digitalizações de obras</option>
          {pastas.map((p) => (
            <option key={p.id} value={`pasta:${p.id}`}>
              Pasta: {p.nome}
            </option>
          ))}
        </Select>
      </Card>

      {/* Pastas de recortes */}
      {pastas.length > 0 && (
        <div data-tutorial="pastas" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {pastas.map((p) => {
            const qtd = arquivos.filter((a) => a.vinculo.tipo === "pasta" && a.vinculo.pastaId === p.id).length
            return (
              <Card key={p.id} className="flex items-start gap-3 p-4">
                <button
                  onClick={() => setFiltroVinculo(`pasta:${p.id}`)}
                  className="flex min-w-0 flex-1 items-start gap-3 text-left"
                >
                  <Folder className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
                  <div className="min-w-0">
                    <p className="font-medium leading-tight">{p.nome}</p>
                    <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{p.descricao}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{qtd} arquivo(s)</p>
                  </div>
                </button>
                {ehAdmin && (
                  <div className="flex">
                    <Button
                      variante="ghost"
                      tamanho="icon"
                      aria-label={`Editar pasta ${p.nome}`}
                      onClick={() => setPastaEdit({ id: p.id, nome: p.nome, descricao: p.descricao })}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button variante="ghost" tamanho="icon" aria-label={`Excluir pasta ${p.nome}`} onClick={() => setExcluindoPasta(p)}>
                      <Trash2 className="h-4 w-4 text-danger" />
                    </Button>
                  </div>
                )}
              </Card>
            )
          })}
        </div>
      )}

      {/* Grade de arquivos */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {filtrados.map((a, i) => (
          // o tutorial explica o primeiro cartão da lista
          <Card key={a.id} data-tutorial={i === 0 ? "arquivo" : undefined} className="flex flex-col overflow-hidden">
            <button
              onClick={() => setVisualizando(a.id)}
              className="flex h-40 items-center justify-center border-b border-border bg-muted/40 text-primary"
              aria-label={`Visualizar ${a.titulo}`}
            >
              {a.formato === "pdf" ? (
                <FileText className="h-14 w-14 text-danger" />
              ) : (
                <ImagemArmazenada id={a.id} alt="" className="h-full w-full" />
              )}
            </button>
            <div className="flex flex-1 flex-col gap-2 p-4">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-medium leading-tight text-pretty">{a.titulo}</h3>
                <Badge
                  className={
                    a.formato === "pdf"
                      ? "border border-danger/30 bg-danger/15 text-danger"
                      : "border border-accent/30 bg-accent/15 text-accent"
                  }
                >
                  {a.formato === "pdf" ? "PDF" : "IMAGEM"}
                </Badge>
              </div>
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                {a.vinculo.tipo === "livro" ? <BookOpen className="h-3.5 w-3.5" /> : <Folder className="h-3.5 w-3.5" />}
                {nomeVinculo(a.vinculo)}
              </p>
              {a.descricao && <p className="line-clamp-2 text-sm text-muted-foreground text-pretty">{a.descricao}</p>}
              {ehAdmin && a.tamanhoOriginal > 0 && (
                <p className="text-xs text-muted-foreground">
                  {formatBytes(a.tamanhoOriginal)} → {formatBytes(a.tamanhoArmazenado)} armazenados
                  {a.compressao !== "nenhuma" && ` (${a.compressao})`}
                </p>
              )}
              <div className="mt-auto flex gap-2 pt-2">
                <Button
                  data-tutorial={i === 0 ? "visualizar" : undefined}
                  variante="outline"
                  tamanho="sm"
                  onClick={() => setVisualizando(a.id)}
                >
                  <Eye className="h-4 w-4" /> Visualizar
                </Button>
                {ehAdmin && (
                  <Button variante="ghost" tamanho="sm" className="text-danger" onClick={() => setExcluindo(a)}>
                    <Trash2 className="h-4 w-4" /> Remover
                  </Button>
                )}
              </div>
            </div>
          </Card>
        ))}
        {filtrados.length === 0 && (
          <Card className="col-span-full p-8 text-center text-muted-foreground">Nenhum arquivo encontrado.</Card>
        )}
      </div>

      {/* Visualizador (RF17) */}
      <Modal aberto={!!atual} onFechar={fecharVisualizador} titulo={atual?.titulo ?? "Visualizador"} largura="max-w-4xl">
        {atual && (
          <div className="space-y-3">
            {atual.formato === "pdf" ? (
              <VisualizadorPdf id={atual.id} titulo={atual.titulo} />
            ) : (
              <ImagemArmazenada id={atual.id} alt={atual.titulo} className="mx-auto max-h-[70vh] rounded-lg object-contain" />
            )}
            {atual.vinculo.tipo === "livro" && (() => {
              const livro = getLivro((atual.vinculo as { livroId: string }).livroId)
              if (!livro) return null
              // US18 / RN04: obra rara, exemplar único ou cordel não sai da biblioteca — a leitura é só digital
              const restrita = !categoriaEmprestavel(livro.categoria)
              return (
                <Aviso tipo={restrita ? "alerta" : "info"}>
                  {restrita ? (
                    <>
                      <strong>{labelCategoria[livro.categoria]}: somente consulta digital.</strong> O original de{" "}
                      <strong>{livro.titulo}</strong> não pode ser emprestado; esta digitalização substitui o
                      manuseio.{" "}
                    </>
                  ) : (
                    <>
                      Vinculado à obra <strong>{livro.titulo}</strong> ({labelCategoria[livro.categoria]}).{" "}
                    </>
                  )}
                  <button className="font-medium text-primary underline" onClick={() => navegar("consulta", livro.id)}>
                    Ver no catálogo
                  </button>
                </Aviso>
              )
            })()}
            {atual.descricao && <p className="text-sm text-muted-foreground text-pretty">{atual.descricao}</p>}
            <p className="text-xs text-muted-foreground">Adicionado em {formatDate(atual.dataUpload)}</p>
          </div>
        )}
      </Modal>

      {ehAdmin && (
        <UploadModal
          aberto={modalUpload}
          onFechar={() => setModalUpload(false)}
          onSalvar={(arq, id) => executar(() => adicionarArquivo(arq, id), () => setModalUpload(false))}
        />
      )}

      <Modal
        aberto={!!pastaEdit}
        onFechar={() => setPastaEdit(null)}
        titulo={pastaEdit?.id ? "Editar pasta de recortes" : "Nova pasta de recortes históricos"}
      >
        {pastaEdit && (
          <div className="space-y-3">
            <Campo rotulo="Nome da pasta">
              {(id) => <Input id={id} value={pastaEdit.nome} onChange={(e) => setPastaEdit({ ...pastaEdit, nome: e.target.value })} />}
            </Campo>
            <Campo rotulo="Descrição">
              {(id) => (
                <Textarea
                  id={id}
                  rows={3}
                  value={pastaEdit.descricao}
                  onChange={(e) => setPastaEdit({ ...pastaEdit, descricao: e.target.value })}
                />
              )}
            </Campo>
            <Rodape>
              <Button variante="outline" onClick={() => setPastaEdit(null)}>
                Cancelar
              </Button>
              <Button
                onClick={() =>
                  executar(() => salvarPasta({ nome: pastaEdit.nome, descricao: pastaEdit.descricao }, pastaEdit.id), () =>
                    setPastaEdit(null),
                  )
                }
              >
                Salvar
              </Button>
            </Rodape>
          </div>
        )}
      </Modal>

      <Confirmar
        aberto={!!excluindo}
        titulo="Remover arquivo"
        mensagem={`O arquivo "${excluindo?.titulo}" será removido do repositório digital.`}
        rotuloConfirmar="Remover"
        perigo
        onCancelar={() => setExcluindo(null)}
        onConfirmar={() => excluindo && executar(() => excluirArquivo(excluindo.id), () => setExcluindo(null))}
      />
      <Confirmar
        aberto={!!excluindoPasta}
        titulo="Excluir pasta"
        mensagem={`A pasta "${excluindoPasta?.nome}" será excluída.`}
        rotuloConfirmar="Excluir"
        perigo
        onCancelar={() => setExcluindoPasta(null)}
        onConfirmar={() => excluindoPasta && executar(() => excluirPasta(excluindoPasta.id), () => setExcluindoPasta(null))}
      />
    </div>
  )
}

function UploadModal({
  aberto,
  onFechar,
  onSalvar,
}: {
  aberto: boolean
  onFechar: () => void
  onSalvar: (arq: Omit<ArquivoDigital, "id" | "dataUpload">, idArmazenado: string) => Promise<boolean>
}) {
  const { livros, pastas, sessao } = useStore()
  // conectado pela API: o arquivo vai para o servidor (S3)
  const token = sessao.perfil === "admin" ? sessao.token : undefined
  const { notificar } = useToast()
  const input = useRef<HTMLInputElement>(null)

  const [formato, setFormato] = useState<FormatoArquivo>("pdf")
  const [titulo, setTitulo] = useState("")
  const [descricao, setDescricao] = useState("")
  const [vinculo, setVinculo] = useState("")
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [enviando, setEnviando] = useState(false)
  // erro exibido no próprio formulário (formato, tamanho ou falha do armazenamento)
  const [erro, setErro] = useState<string | null>(null)

  function limpar() {
    setTitulo("")
    setDescricao("")
    setVinculo("")
    setArquivo(null)
    setErro(null)
    if (input.current) input.current.value = ""
  }

  // confere o formato e o tamanho assim que o arquivo é escolhido (T20)
  function escolher(f: File | null) {
    setErro(null)
    setArquivo(f)
    if (!f) return
    const valido = formato === "pdf" ? pdfValido(f) : imagemValida(f)
    if (!valido) {
      setErro(
        formato === "pdf"
          ? "Formato não permitido: escolha um arquivo PDF (.pdf)."
          : "Formato não permitido: escolha uma imagem WEBP, JPG ou PNG.",
      )
    } else if (formato === "imagem" && f.size > LIMITE_IMAGEM_ORIGINAL_MB * 1024 * 1024) {
      // o PDF é conferido depois da compressão, em armazenarPdf
      setErro(`Imagem grande demais (${formatBytes(f.size)}): o limite é ${LIMITE_IMAGEM_ORIGINAL_MB} MB.`)
    }
  }

  async function enviar() {
    if (!arquivo) return setErro("Selecione o arquivo.")
    if (erro) return
    if (!vinculo) return setErro("Vincule o arquivo a uma obra ou pasta já cadastrada.")
    const [tipo, id] = vinculo.split(":")
    const v: VinculoArquivo = tipo === "livro" ? { tipo: "livro", livroId: id } : { tipo: "pasta", pastaId: id }
    setEnviando(true)
    setErro(null)
    try {
      // no bucket: digitalização de obra fica em "acervo/"; de pasta histórica, em "documentos/"
      const servidor = token ? { token, destino: tipo === "livro" ? ("acervo" as const) : ("documentos" as const) } : undefined
      const armazenado =
        formato === "pdf" ? await armazenarPdf(arquivo, undefined, servidor) : await armazenarImagem(arquivo, undefined, servidor)
      const salvou = await onSalvar(
        {
          titulo: titulo || arquivo.name.replace(/\.[^.]+$/, ""),
          formato,
          nomeArquivo: arquivo.name,
          descricao: descricao.trim() || undefined,
          vinculo: v,
          tamanhoOriginal: armazenado.tamanhoOriginal,
          tamanhoArmazenado: armazenado.tamanhoArmazenado,
          compressao: armazenado.compressao,
        },
        armazenado.id,
      )
      if (salvou) limpar()
      else removerArquivos([armazenado.id], token)
    } catch (err) {
      setErro((err as Error).message)
      notificar((err as Error).message, false)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <Modal aberto={aberto} onFechar={onFechar} titulo="Anexar arquivo ao repositório">
      <div className="space-y-3">
        <Campo rotulo="Tipo de arquivo">
          {(id) => (
            <Select
              id={id}
              value={formato}
              onChange={(e) => {
                setFormato(e.target.value as FormatoArquivo)
                setArquivo(null)
                setErro(null)
                if (input.current) input.current.value = ""
              }}
            >
              <option value="pdf">PDF (digitalização de obra ou documento)</option>
              <option value="imagem">Imagem (WEBP, JPG ou PNG)</option>
            </Select>
          )}
        </Campo>
        <Campo
          rotulo="Arquivo"
          dica={
            formato === "pdf"
              ? `Somente .pdf, até ${LIMITE_PDF_MB} MB depois da compressão.`
              : `Somente WEBP, JPG e PNG, até ${LIMITE_IMAGEM_ORIGINAL_MB} MB.`
          }
        >
          {(id) => (
            <Input
              id={id}
              ref={input}
              type="file"
              accept={formato === "pdf" ? ".pdf,application/pdf" : ACCEPT_IMAGEM}
              aria-invalid={!!erro}
              className="py-1.5 file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-1 file:text-sm"
              onChange={(e) => escolher(e.target.files?.[0] ?? null)}
            />
          )}
        </Campo>
        {arquivo && !erro && (
          <p className="text-xs text-muted-foreground">
            {arquivo.name} · {formatBytes(arquivo.size)}
          </p>
        )}
        <Campo rotulo="Vincular a" dica="O arquivo precisa estar ligado a uma obra ou pasta já cadastrada.">
          {(id) => (
            <Select id={id} value={vinculo} onChange={(e) => setVinculo(e.target.value)}>
              <option value="">Selecione...</option>
              <optgroup label="Obras do acervo">
                {livros.map((l) => (
                  <option key={l.id} value={`livro:${l.id}`}>
                    {l.titulo}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Pastas de recortes">
                {pastas.map((p) => (
                  <option key={p.id} value={`pasta:${p.id}`}>
                    {p.nome}
                  </option>
                ))}
              </optgroup>
            </Select>
          )}
        </Campo>
        <Campo rotulo="Título">
          {(id) => <Input id={id} value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Ex.: Recorte de jornal - 1950" />}
        </Campo>
        <Campo rotulo="Descrição (opcional)">
          {(id) => <Textarea id={id} rows={3} value={descricao} onChange={(e) => setDescricao(e.target.value)} />}
        </Campo>
        {erro ? (
          <div role="alert">
            <Aviso tipo="erro">{erro}</Aviso>
          </div>
        ) : (
          <Aviso tipo="info">O arquivo é comprimido antes de ser armazenado.</Aviso>
        )}
        <Rodape>
          <Button variante="outline" onClick={onFechar}>
            Cancelar
          </Button>
          <Button onClick={enviar} disabled={enviando || !!erro}>
            {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            {enviando ? (token ? "Comprimindo e enviando..." : "Comprimindo...") : "Anexar"}
          </Button>
        </Rodape>
      </div>
    </Modal>
  )
}
