// Teste de ponta a ponta com Chrome headless via DevTools Protocol (sem dependências).
// Uso: npm run build, depois npm run preview em outro terminal, depois npm run testar-navegador
import { spawn } from "node:child_process"
import { mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe"
const BASE = "http://localhost:4173/"
const SAIDA = new URL("../.verificar/telas/", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1")
mkdirSync(SAIDA, { recursive: true })
const perfil = join(tmpdir(), "ct-chrome-" + Date.now())

const chrome = spawn(CHROME, [
  "--headless=new",
  "--remote-debugging-port=9333",
  `--user-data-dir=${perfil}`,
  "--no-first-run",
  "--window-size=1366,900",
  "about:blank",
])

const espera = (ms) => new Promise((r) => setTimeout(r, ms))
let wsUrl
for (let i = 0; i < 50 && !wsUrl; i++) {
  await espera(200)
  try {
    const alvos = await (await fetch("http://127.0.0.1:9333/json")).json()
    wsUrl = alvos.find((t) => t.type === "page")?.webSocketDebuggerUrl
  } catch {}
}
const ws = new WebSocket(wsUrl)
await new Promise((r) => (ws.onopen = r))
let id = 0
const pendentes = new Map()
const erros = []
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data)
  if (msg.id && pendentes.has(msg.id)) {
    pendentes.get(msg.id)(msg)
    pendentes.delete(msg.id)
  }
  if (msg.method === "Runtime.exceptionThrown") erros.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text)
  if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error")
    erros.push(msg.params.args.map((a) => a.value ?? a.description).join(" "))
}
const cdp = (method, params = {}) =>
  new Promise((r) => {
    const n = ++id
    pendentes.set(n, r)
    ws.send(JSON.stringify({ id: n, method, params }))
  })
const js = async (expr) => {
  const r = await cdp("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "erro JS")
  return r.result?.result?.value
}
const foto = async (nome) => {
  const r = await cdp("Page.captureScreenshot", { format: "png" })
  writeFileSync(join(SAIDA, nome + ".png"), Buffer.from(r.result.data, "base64"))
}
const ir = async (hash) => {
  await js(`location.hash = ${JSON.stringify(hash)}`)
  await espera(500)
}
const texto = () => js("document.body.innerText.replace(/\\u00a0/g, ' ')")
const clicar = (rotulo) =>
  js(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.trim().includes(${JSON.stringify(rotulo)}) && !x.disabled); if (!b) return false; b.click(); return true })()`)
const digitar = (seletor, valor) =>
  js(`(() => { const el = document.querySelector(${JSON.stringify(seletor)}); const set = Object.getOwnPropertyDescriptor(el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value').set; set.call(el, ${JSON.stringify(valor)}); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true })()`)
const toast = () => js(`[...document.querySelectorAll('[role=status] span')].map(s => s.innerText).join(' | ')`)
// preenche o campo cujo <label> tem exatamente o texto informado
const preencher = async (rotulo, valor) => {
  const id = await js(
    `[...document.querySelectorAll('label')].find(x => x.innerText.trim() === ${JSON.stringify(rotulo)})?.htmlFor ?? null`,
  )
  if (!id) throw new Error("campo não encontrado: " + rotulo)
  return digitar(`[id="${id}"]`, valor)
}
// data local (AAAA-MM-DD) a n dias de hoje
const dataISO = (n) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
const slideAtual = () =>
  js(`document.querySelector('[aria-roledescription=slide][aria-hidden=false]')?.getAttribute('aria-label') ?? ''`)
const opacidadeLerMais = () =>
  js(`(() => { const s = document.querySelector('[aria-roledescription=slide][aria-hidden=false]'); const b = [...s.querySelectorAll('button')].find(x => x.innerText.includes('Ler mais')); return getComputedStyle(b.parentElement.parentElement.parentElement).opacity })()`)

let falhas = 0
const ok = (c, nome) => {
  console.log(`${c ? "ok  " : "FALHOU"} ${nome}`)
  if (!c) falhas++
}

await cdp("Runtime.enable")
await cdp("Page.enable")
await cdp("Page.navigate", { url: BASE })
await espera(2500)

// ---------------- Visitante ----------------
let t = await texto()
ok(t.includes("Mural Cultural") && t.includes("Festival de Cordel"), "visitante vê o mural (RF12)")
ok(!t.includes("Circulação") && !t.includes("Sócios-leitores"), "visitante não vê menu administrativo (RNF02)")
await foto("01-mural-visitante")

// Mural em slides
ok(await js("!!document.querySelector('[aria-roledescription=carrossel]')"), "mural exibe as publicações em slides")
const primeiro = await slideAtual()
await js(`document.querySelector('[aria-label="Próximo slide"]').click()`)
await espera(900)
ok((await slideAtual()) !== primeiro, "botão de próximo slide troca a publicação")
await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1300, y: 880 })
await espera(400)
ok((await opacidadeLerMais()) === "0", "'Ler mais' fica oculto sem o cursor")
const caixa = await js(
  `(() => { const r = document.querySelector('[aria-roledescription=slide][aria-hidden=false]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`,
)
await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: caixa.x, y: caixa.y })
await espera(500)
ok((await opacidadeLerMais()) === "1", "'Ler mais' aparece ao passar o cursor no slide")
const parado = await slideAtual()
await espera(6800)
ok((await slideAtual()) === parado, "slide não troca enquanto o cursor está sobre ele")
await foto("01b-mural-slide-cursor")
await js(`[...document.querySelector('[aria-roledescription=slide][aria-hidden=false]').querySelectorAll('button')].find(x => x.innerText.includes('Ler mais')).click()`)
await espera(400)
t = await texto()
ok((await js("!!document.querySelector('[role=dialog]')")) && t.includes(parado.split(": ").slice(1).join(": ")), "'Ler mais' abre a publicação completa")
await js("document.querySelector('[aria-label=Fechar]')?.click()")
await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1300, y: 880 })
await espera(300)

// Tutorial das telas (ícone ? na barra fixa do topo)
const BOTAO_AJUDA = JSON.stringify('header [aria-label="Como usar esta tela"]')
const passoTutorial = () => js(`document.querySelector('[role=dialog] h2')?.innerText ?? ''`)
const balaoTutorial = () => js(`document.querySelector('[role=dialog]')?.innerText ?? ''`)
// abre o tutorial da tela pelo "?" do topo e percorre todos os passos; devolve os títulos
// (o texto de todos os balões fica em textoTutorial)
let textoTutorial = ""
const percorrerTutorial = async () => {
  await js(`document.querySelector(${BOTAO_AJUDA}).click()`)
  await espera(700)
  const titulos = [await passoTutorial()]
  textoTutorial = await balaoTutorial()
  while (await clicar("Próximo")) {
    await espera(600)
    titulos.push(await passoTutorial())
    textoTutorial += "\n" + (await balaoTutorial())
  }
  return titulos
}
ok(await js(`!!document.querySelector(${BOTAO_AJUDA})`), "barra do topo tem o ícone de ajuda (?) no mural")
const titulosMural = await percorrerTutorial()
ok(titulosMural[0] === "Boas-vindas ao Mural Cultural", "'?' abre o tutorial do mural no primeiro passo")
ok(titulosMural.at(-1) === "Rever o tutorial", "último passo aponta o '?' da barra do topo")
ok(!titulosMural.includes("Publicar no mural"), "tutorial do visitante pula o botão de publicar (só do administrador)")
ok(
  ["Buscar no mural", "Filtrar por tipo", "Publicações", "Destaques do acervo"].every((p) => titulosMural.includes(p)),
  "tutorial explica a busca, o filtro, as publicações e os destaques",
)
await foto("01c-mural-tutorial")
await clicar("Concluir")
await espera(400)
ok(!(await js("!!document.querySelector('[role=dialog]')")), "'Concluir' fecha o tutorial")
await js(`document.querySelector(${BOTAO_AJUDA}).click()`)
await espera(500)
await cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 })
await espera(300)
ok(!(await js("!!document.querySelector('[role=dialog]')")), "Esc fecha o tutorial")

// Criar conta (cadastro de usuário)
await ir("#/entrar")
ok(await clicar("Criar conta"), "tela de login oferece 'Criar conta'")
await espera(400)
await js("document.querySelector('form').requestSubmit()")
await espera(300)
ok((await texto()).includes("nome completo"), "cadastro valida campos obrigatórios")
await preencher("Nome completo", "Carla Mendes Rocha")
await preencher("CPF", "390.533.447-05")
ok((await texto()).includes("RG (opcional)"), "RG aparece marcado como (opcional) no cadastro")
// RG não é preenchido de propósito: o campo é opcional
await preencher("Telefone", "(82) 99876-5432")
await preencher("E-mail", "carla.rocha@email.com")
await preencher("Rua", "Rua Nova")
await preencher("Número", "10")
await preencher("Bairro", "Centro")
await preencher("CEP", "57300-100")
await preencher("Senha", "segredo1")
await preencher("Confirmar senha", "outra")
await js("document.querySelector('form input[type=checkbox]').click()")
await js("document.querySelector('form').requestSubmit()")
await espera(300)
ok((await texto()).includes("As senhas não conferem"), "cadastro confere a confirmação da senha")
await preencher("Confirmar senha", "segredo1")
await js("document.querySelector('form').requestSubmit()")
await espera(300)
ok((await texto()).includes("Informe a data de nascimento"), "cadastro exige a data de nascimento (US29)")
await preencher("Data de nascimento", dataISO(-11 * 365))
await js("document.querySelector('form').requestSubmit()")
await espera(300)
ok((await texto()).includes("a partir dos 12 anos"), "cadastro de menor de 12 anos recusado (US29)")
await preencher("Data de nascimento", "1994-06-12")
await js("document.querySelector('form').requestSubmit()")
await espera(600)
ok((await toast()).includes("Conta criada") && (await texto()).includes("Carla"), "conta criada e usuário já entra no sistema")
await clicar("Sair")
await espera(400)
await ir("#/entrar")
await digitar("input[autocomplete=username]", "390.533.447-05")
await digitar("input[autocomplete=current-password]", "segredo1")
await js("document.querySelector('form').requestSubmit()")
await espera(600)
ok((await texto()).includes("Carla"), "nova conta entra com CPF e senha")
await clicar("Sair")
await espera(400)
await ir("#/mural")

await ir("#/consulta")
t = await texto()
ok(t.includes("obra(s) encontrada(s)"), "consulta pública sem login (RF06)")
await digitar('input[aria-label="Termo de busca"]', "assare")
await espera(300)
t = await texto()
ok(t.includes("Cante lá que eu canto cá") && t.includes("1 obra(s)") === false, "busca ignora acentos (autor Assaré)")
ok(t.includes("Consulta local"), "RN04 obra de cordel marcada como consulta local")
await digitar('input[aria-label="Termo de busca"]', "")
await digitar('select[aria-label="Filtrar por seção"]', "M")
await espera(300)
t = await texto()
ok(t.includes("Menino de Engenho") && !t.includes("Vidas Secas"), "filtro por seção (RN22)")
await foto("02-consulta")
await digitar('select[aria-label="Filtrar por seção"]', "todas")
await digitar('select[aria-label="Filtrar por categoria"]', "cordel")
await espera(300)
t = await texto()
ok(t.includes("Cante lá que eu canto cá") && !t.includes("Menino de Engenho") && !t.includes("O Quinze"), "US16 filtro por categoria")
await digitar('select[aria-label="Filtrar por categoria"]', "todas")
await digitar('select[aria-label="Buscar em"]', "autor")
await digitar('input[aria-label="Termo de busca"]', "rachel")
await espera(300)
t = await texto()
ok(t.includes("O Quinze") && !t.includes("Menino de Engenho"), "US16 busca só por autor")
await digitar('select[aria-label="Buscar em"]', "titulo")
await espera(300)
ok(!(await texto()).includes("O Quinze"), "US16 busca só por título não acha pelo nome do autor")
await digitar('select[aria-label="Buscar em"]', "todos")
await digitar('input[aria-label="Termo de busca"]', "")

// Tutorial da consulta pública
await espera(300)
const titulosConsulta = await percorrerTutorial()
ok(titulosConsulta[0] === "Buscar no acervo", "'?' abre o tutorial da consulta pública")
ok(
  ["Onde buscar", "Filtrar por categoria", "Filtrar por seção", "Só com exemplar disponível", "Cartão da obra", "Ver detalhes"].every(
    (p) => titulosConsulta.includes(p),
  ),
  "tutorial da consulta explica a busca, os filtros, o cartão da obra e os detalhes",
)
ok(textoTutorial.includes("entre como sócio-leitor"), "tutorial da consulta orienta o visitante a entrar para reservar")
await foto("02b-consulta-tutorial")
await clicar("Concluir")
await espera(300)

// Tutorial do repositório digital
await ir("#/repositorio")
await espera(300)
const titulosRepositorio = await percorrerTutorial()
ok(titulosRepositorio[0] === "Boas-vindas ao Repositório Digital", "'?' abre o tutorial do repositório digital")
ok(
  ["Buscar no repositório", "Filtrar arquivos", "Pastas de recortes", "Cartão do arquivo", "Visualizar"].every((p) =>
    titulosRepositorio.includes(p),
  ),
  "tutorial do repositório explica a busca, o filtro, as pastas e os arquivos",
)
ok(
  !titulosRepositorio.includes("Nova pasta") && !titulosRepositorio.includes("Anexar arquivo"),
  "tutorial do visitante pula os botões de nova pasta e anexar (só do administrador)",
)
await foto("03b-repositorio-tutorial")
await clicar("Concluir")
await espera(300)

await ir("#/entrar")
ok(!(await js(`!!document.querySelector(${BOTAO_AJUDA})`)), "tela sem tutorial não mostra o '?' na barra do topo")

await ir("#/consulta/l6")
await espera(400)
t = await texto()
ok(t.includes("A Hora da Estrela") && t.includes("Indisponível") && !t.includes("Em restauro"), "RN30 visitante vê 'Indisponível' no lugar de 'Em restauro'")
await foto("03-detalhe-obra-rn30")

await ir("#/acervo")
t = await texto()
ok(!t.includes("Nova obra"), "visitante redirecionado ao tentar abrir o acervo (RNF02)")

await ir("#/repositorio/demo-pdf-fundacao")
await espera(1500)
const iframe = await js("!!document.querySelector('iframe[src^=\"blob:\"]')")
ok(iframe, "PDF descomprimido e exibido no navegador (RF17)")
ok((await texto()).includes("somente consulta digital"), "obra rara: aviso de somente consulta digital (US18)")
await foto("04-visualizador-pdf")

// ---------------- Sócio com pendências ----------------
await ir("#/entrar")
await digitar("#" + (await js("document.querySelector('input[autocomplete=username]').id")), "529.982.247-25")
await digitar("input[autocomplete=current-password]", "senha-errada")
await js("document.querySelector('form').requestSubmit()")
await espera(300)
t = await texto()
ok(t.includes("Usuário ou senha incorretos"), "senha errada recusada")
await digitar("input[autocomplete=current-password]", "123456")
await js("document.querySelector('form').requestSubmit()")
await espera(800)
t = await texto()
ok(t.includes("Você possui pendências"), "RN11 alerta de pendências ao entrar")
await foto("05-alerta-pendencias")
await clicar("Ver minhas pendências")
await espera(500)
t = await texto()
ok(t.includes("Bloqueado") && t.includes("Meu histórico de leitura"), "Minha Área com situação e histórico (RF04)")
await foto("06-minha-area")

// Tutorial da Minha Área (sócio com pendências: o quadro de pendências entra no tutorial)
const titulosMinhaArea = await percorrerTutorial()
ok(titulosMinhaArea[0] === "Boas-vindas à Minha Área", "'?' abre o tutorial da Minha Área")
ok(
  ["Pendências", "Resumo", "Meus empréstimos em andamento", "Meus livros reservados", "Minhas multas", "Próximos agendamentos de mesa", "Avisos de prazo", "Meu histórico de leitura"].every(
    (p) => titulosMinhaArea.includes(p),
  ) && textoTutorial.includes("Justificar e pedir abono"),
  "tutorial da Minha Área explica as pendências, os empréstimos, as reservas, as multas, os agendamentos, os avisos e o histórico",
)
await foto("06b-minha-area-tutorial")
await clicar("Concluir")
await espera(300)

await ir("#/socios")
t = await texto()
ok(!t.includes("Novo sócio-leitor"), "sócio não acessa gestão de sócios (RN29)")

await ir("#/consulta/l7")
await espera(400)
await clicar("Reservar para retirada")
await espera(300)
ok((await toast()).includes("Reserva bloqueada"), "RN08 sócio bloqueado não consegue reservar")
await js("document.querySelector('[aria-label=Fechar]')?.click()")

await ir("#/mesas")
await espera(300)
t = await texto()
ok(t.includes("Manhã") && t.includes("Tarde") && t.includes("Noite"), "grade de mesas por turno (RN10)")
await foto("07-mesas")

// Tutorial das mesas de estudo (sócio-leitor)
const titulosMesas = await percorrerTutorial()
ok(titulosMesas[0] === "Escolha o espaço", "'?' abre o tutorial das mesas de estudo")
ok(
  ["Data", "Regras do agendamento", "Confirmação de uso", "Turnos e mesas", "Meus agendamentos", "Minhas posições na fila"].every(
    (p) => titulosMesas.includes(p),
  ),
  "tutorial das mesas explica a data, as regras, a confirmação, os turnos, os agendamentos e a fila",
)
ok(!titulosMesas.includes("Dados da criança"), "tutorial das mesas de estudo não mostra os dados da criança")
await foto("07b-mesas-tutorial")
await clicar("Concluir")
await espera(300)

// Espaço Kids (US29): agendamento para uma criança sem cadastro, ligada à sócia
await clicar("Espaço Kids")
await espera(300)
await preencher("Data", dataISO(2))
await espera(300)
t = await texto()
ok(t.includes("Dados da criança") && t.includes("Mesa Kids 1"), "aba Espaço Kids com as mesas Kids e os dados da criança")
const titulosKids = await percorrerTutorial()
ok(
  titulosKids.includes("Dados da criança") && textoTutorial.includes("1 turno por dia"),
  "tutorial do Espaço Kids explica os dados da criança e a regra de 1 turno por dia",
)
await clicar("Concluir")
await espera(300)
const agendarKids = () =>
  js(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.innerText.trim() === 'Agendar'); b?.click(); return !!b })()`)
await agendarKids()
await espera(300)
ok((await js("document.querySelectorAll('[aria-invalid=true]').length")) === 1 && (await texto()).includes("nome completo da criança"), "criança sem nome: campo apontado")
await preencher("Nome completo da criança", "Davi Souza Lima")
await preencher("CPF da criança", "123.456.789-00")
await agendarKids()
await espera(300)
ok((await texto()).includes("CPF da criança inválido"), "CPF inválido da criança recusado e indicado no campo")
await preencher("CPF da criança", "715.304.928-23")
await preencher("Data de nascimento", dataISO(-13 * 365))
await agendarKids()
await espera(300)
t = await texto()
ok(
  t.includes("própria conta de sócio-leitor") && t.includes("responsável e agendar o Espaço Kids para uma criança a partir dos 18 anos"),
  "criança com 12 anos ou mais recusada no Espaço Kids (responsável só aos 18)",
)
await preencher("Data de nascimento", dataISO(-7 * 365))
await agendarKids()
await espera(400)
t = await texto()
ok((await toast()).includes("agendada para Davi") && t.includes("Criança: Davi Souza Lima") && t.includes("Responsável: você"), "Espaço Kids agendado e criança vinculada à responsável")
await foto("07b-espaco-kids")

await clicar("Sair")
await espera(400)

// ---------------- Administrador ----------------
await ir("#/entrar")
await digitar("input[autocomplete=username]", "admin")
await digitar("input[autocomplete=current-password]", "admin123")
await js("document.querySelector('form').requestSubmit()")
await espera(800)
t = await texto()
ok(t.includes("Circulação") && t.includes("Empréstimos em andamento"), "admin entra na Circulação")
await foto("08-circulacao")

// Tutorial da circulação (aba Empréstimos)
const titulosCirc = await percorrerTutorial()
ok(
  ["Resumo da circulação", "Abas", "Buscar", "Novo empréstimo", "Empréstimos"].every((p) => titulosCirc.includes(p)) &&
    textoTutorial.includes("Renovar"),
  "tutorial da circulação explica o resumo, as abas, a busca, o novo empréstimo e a lista de empréstimos",
)
await foto("08b-circulacao-tutorial")
await clicar("Concluir")
await espera(300)

// RN08: Maria Joana bloqueada (sócio localizado pela busca por nome ou CPF, T05)
const escolherSocio = async (busca, nome) => {
  await preencher("Sócio-leitor", busca)
  await espera(250)
  return js(`(() => { const o = [...document.querySelectorAll('[role=dialog] [role=option]')].find(x => x.innerText.includes(${JSON.stringify(nome)})); o?.click(); return !!o })()`)
}
await clicar("Novo empréstimo")
await espera(300)
ok(await escolherSocio("529.982", "Maria Joana"), "busca de sócio pelo CPF no empréstimo (T05)")
await espera(200)
t = await texto()
ok(t.includes("Novos empréstimos estão bloqueados"), "RN08 aviso de bloqueio no empréstimo")
ok(
  t.includes("Data de saída") && t.includes("Devolução prevista") && (await js(`[...document.querySelectorAll('[role=dialog] button')].find(b => b.innerText.includes('Confirmar empréstimo'))?.disabled`)),
  "datas exibidas e confirmação travada para sócio bloqueado (US10)",
)
// João Pedro: empréstimo de um exemplar de cordel deve ser recusado na lista
await clicar("Trocar")
await espera(200)
ok(await escolherSocio("joao", "João Pedro"), "busca de sócio pelo nome, sem acento")
await preencher("Exemplar", "Cante")
await espera(300)
t = await texto()
ok(t.includes("consulta local"), "RN04 exemplar de cordel aparece como não emprestável")
await preencher("Exemplar", "Vidas")
await espera(300)
await js(`[...document.querySelectorAll('[role=dialog] [role=listbox][aria-label=Exemplares] [role=option]')].find(o => !o.disabled)?.click()`)
await clicar("Confirmar empréstimo")
await espera(400)
ok((await toast()).includes("Empréstimo registrado"), "empréstimo registrado com prazo de 14 dias (RN02)")

// Renovação: só aparece quando é permitida (T19)
ok(
  await js(`(() => { const tr = [...document.querySelectorAll('tbody tr')].find(r => r.innerText.includes('Maria Joana')); return !!tr && !tr.innerText.includes('Renovar') && tr.innerText.includes('Não renovável') })()`),
  "renovação oculta para empréstimo atrasado (T19)",
)
await clicar("Renovar")
await espera(300)
ok((await toast()).includes("renovado"), "renovação acrescenta 14 dias (RN02)")

// Devolução com atraso (Maria Joana, emp1)
const devolveu = await js(`(() => { const tr = [...document.querySelectorAll('tbody tr')].find(r => r.innerText.includes('Maria Joana')); const b = tr && [...tr.querySelectorAll('button')].find(x => x.innerText.includes('Devolver')); b?.click(); return !!b })()`)
await espera(300)
t = await texto()
ok(devolveu && t.includes("5 dia(s) de atraso") && t.includes("R$ 5,00"), "RN03 multa de R$ 1,00/dia calculada na devolução")
await foto("09-devolucao-atraso")
await clicar("Confirmar devolução")
await espera(400)
ok((await toast()).includes("Multa por atraso"), "multa de atraso gerada")

// Julgar justificativa (Ana Beatriz)
await clicar("Multas")
await espera(300)
await clicar("Julgar justificativa")
await espera(300)
await digitar("[role=dialog] textarea", "curto")
await clicar("Deferir (abonar multa)")
await espera(300)
ok((await toast()).includes("parecer"), "RN07 parecer obrigatório")
await digitar("[role=dialog] textarea", "Atestado médico apresentado no balcão comprova a internação.")
await clicar("Deferir (abonar multa)")
await espera(300)
ok((await toast()).includes("abonada"), "RN07 multa abonada com justificativa registrada")
await foto("10-multas")
const titulosMultas = await percorrerTutorial()
ok(
  titulosMultas.includes("Multas") && !titulosMultas.includes("Empréstimos") && textoTutorial.includes("Registrar pagamento"),
  "tutorial da circulação acompanha a aba aberta (Multas)",
)
await clicar("Concluir")
await espera(300)

// Acervo: desbaste de exemplar disponível deve ser recusado; ocioso aceito
await ir("#/acervo")
const titulosAcervo = await percorrerTutorial()
ok(
  ["Abas do acervo", "Nova obra", "Exemplares por status", "Buscar e filtrar", "Totais", "Obra do catálogo"].every((p) =>
    titulosAcervo.includes(p),
  ) && !titulosAcervo.includes("Exemplares aptos a desbaste"),
  "tutorial do acervo explica as abas, a nova obra, os status, a busca e a obra do catálogo",
)
await foto("10b-acervo-tutorial")
await clicar("Concluir")
await espera(300)
await clicar("Aptos a desbaste")
await espera(300)
const titulosDesbaste = await percorrerTutorial()
ok(
  titulosDesbaste.includes("Exemplares aptos a desbaste") && !titulosDesbaste.includes("Obra do catálogo"),
  "tutorial do acervo na aba de desbaste explica os exemplares aptos",
)
await clicar("Concluir")
await espera(300)
t = await js("document.querySelector('main').innerText") // sem os avisos (toasts) ainda na tela
ok(t.includes("BMA-1008") && t.includes("BMA-1014") && !t.includes("BMA-1001"), "RN31 somente ociosos/danificados aparecem para desbaste")
await clicar("Desbastar")
await espera(300)
await clicar("Confirmar desbaste")
await espera(300)
ok((await toast()).includes("Anexe o relatório"), "RN24 relatório obrigatório no desbaste")
await digitar("[role=dialog] textarea", "Exemplar sem empréstimos há mais de 5 anos; a obra possui outro exemplar em bom estado.")
await clicar("Confirmar desbaste")
await espera(300)
ok((await toast()).includes("desbastado"), "desbaste com relatório concluído")
await clicar("Obras e exemplares")
await clicar("Nova obra")
await espera(300)
await foto("11-cadastro-obra")
await js("document.querySelector('[aria-label=Fechar]')?.click()")

// Parcerias: RN26
await ir("#/parcerias")
const titulosParcerias = await percorrerTutorial()
ok(
  ["Parcerias e doações", "Novo cadastro", "Registrar aquisição", "Registrar doação", "Instituições e pessoas cadastradas", "Histórico de doações e aquisições"].every(
    (p) => titulosParcerias.includes(p),
  ),
  "tutorial das parcerias explica os cadastros, a aquisição, a doação e o histórico",
)
await clicar("Concluir")
await espera(300)
await clicar("Registrar doação")
await espera(300)
await digitar("[role=dialog] select", "inst3")
await espera(200)
t = await texto()
ok(t.includes("já recebeu 1 de 1"), "RN26 aviso de limite da pessoa física")
await js("document.querySelector('[aria-label=Fechar]')?.click()")
await foto("12-parcerias")

// Notificações
await ir("#/notificacoes")
t = await texto()
ok(t.includes("Avisos de prazo") && t.includes("Vence hoje") && !t.includes("sem e-mail"), "RF05 avisos de prazo registrados no sistema")
await foto("13-notificacoes")
const titulosNotif = await percorrerTutorial()
ok(
  ["Como os avisos funcionam", "Resumo dos avisos", "Executar rotina agora", "Avisos de prazo"].every((p) => titulosNotif.includes(p)),
  "tutorial das notificações explica a rotina, o resumo, a execução manual e a lista de avisos",
)
await clicar("Concluir")
await espera(300)

// Sócios
await ir("#/socios")
const titulosSocios = await percorrerTutorial()
ok(
  ["Sócios-leitores cadastrados", "Novo sócio-leitor", "Buscar sócio-leitor", "Filtrar por situação", "Lista de sócios-leitores"].every(
    (p) => titulosSocios.includes(p),
  ) && textoTutorial.includes("LGPD"),
  "tutorial dos sócios explica o cadastro, a busca, o filtro por situação e a ficha",
)
await clicar("Concluir")
await espera(300)
await clicar("Novo sócio-leitor")
await espera(300)
await foto("14-cadastro-socio")
await clicar("Cadastrar")
await espera(300)
ok((await toast()).length > 0, "validação no cadastro de sócio")
await js("document.querySelector('[aria-label=Fechar]')?.click()")

await ir("#/importacao")
await foto("15-importacao")
const titulosImport = await percorrerTutorial()
ok(
  ["Importação de planilhas", "O que será importado", "Arquivo CSV", "Baixar modelo"].every((p) => titulosImport.includes(p)) &&
    !titulosImport.includes("Pré-visualização"),
  "tutorial da importação explica o tipo, o arquivo e o modelo (sem pré-visualização antes do arquivo)",
)
await clicar("Concluir")
await espera(300)
await ir("#/backups")
t = await texto()
ok(t.includes("Automático"), "RNF05 backup automático do dia gerado")
const titulosBackups = await percorrerTutorial()
ok(
  ["Como os backups funcionam", "Gerar backup agora", "Baixar dados atuais", "Importar arquivo de backup", "Backups armazenados", "Restaurar demonstração"].every(
    (p) => titulosBackups.includes(p),
  ),
  "tutorial dos backups explica a geração, o download, a importação, a lista e a demonstração",
)
await clicar("Concluir")
await espera(300)

// Espaço Kids: o responsável precisa ter 18 anos ou mais (Lucas tem 17 nos dados de demonstração)
await ir("#/mesas")
await clicar("Espaço Kids")
await espera(300)
ok(
  await js(`[...document.querySelectorAll('option')].some(o => o.innerText.includes('Lucas Ferreira Lima (menor de 18 anos)') && o.disabled)`),
  "Espaço Kids: sócio-leitor menor de 18 anos não pode ser escolhido como responsável",
)
const titulosMesasAdmin = await percorrerTutorial()
ok(
  ["Sócio-leitor", "Agendamentos do dia", "Fila de espera do dia"].every((p) => titulosMesasAdmin.includes(p)) &&
    textoTutorial.includes("Confirmar uso"),
  "tutorial das mesas do administrador explica a escolha do sócio, a confirmação de uso e a fila do dia",
)
await clicar("Concluir")
await espera(300)

// ---------------- Acompanhamento das mesas (US30) ----------------
// Relógio de teste: a partir do próximo carregamento, o app vê a hora de hoje escolhida
// aqui (deslocamento guardado no localStorage, lido a cada leitura do relógio)
await cdp("Page.addScriptToEvaluateOnNewDocument", {
  source: `(() => {
    const Real = Date
    const desvio = () => Number(localStorage.getItem("ct-teste:desvio") || 0)
    class Relogio extends Real {
      constructor(...a) { if (a.length === 0) super(Real.now() + desvio()); else super(...a) }
      static now() { return Real.now() + desvio() }
    }
    window.Date = Relogio
  })()`,
})
const emHoje = (h, m) => {
  const d = new Date()
  d.setHours(h, m, 0, 0)
  return d
}
const ajustarRelogio = (h, m) => js(`localStorage.setItem("ct-teste:desvio", "${emHoje(h, m).getTime() - Date.now()}")`)
// linha do agendamento da pessoa (não a de quem passou a vaga para ela)
const linhaDoTurno = (nome) =>
  js(`[...document.querySelectorAll('[aria-label="Agendamentos do turno"] li')].find(li => li.innerText.replace(${JSON.stringify("para " + nome)}, "").includes(${JSON.stringify(nome)}))?.innerText ?? ""`)
const textoPrincipal = () => js("document.querySelector('main').innerText")

// Hoje à tarde: as 4 mesas de estudo ocupadas, Lucas sem uso confirmado; na fila, João (que já
// tem a noite agendada) e depois Carla. No Espaço Kids, Helena sem uso e sem fila. À noite,
// João e Pedro ainda sem confirmação.
const ontem = new Date(Date.now() - 864e5)
const agendado = (id, mesaId, socioId, turno, extra = {}) => ({
  id, mesaId, socioId, data: dataISO(0), turno, status: "confirmado", origem: "direto", criadoEm: ontem.toISOString(), ...extra,
})
const cenario = {
  agendamentos: [
    agendado("us30-1", "mesa1", "s3", "tarde", { usoConfirmadoEm: emHoje(13, 5).toISOString() }),
    agendado("us30-2", "mesa2", "s5", "tarde"),
    agendado("us30-3", "mesa3", "s4", "tarde", { usoConfirmadoEm: emHoje(13, 6).toISOString() }),
    agendado("us30-4", "mesa4", "s1", "tarde", { usoConfirmadoEm: emHoje(13, 7).toISOString() }),
    agendado("us30-5", "kids1", "s3", "tarde", { crianca: { nome: "Helena Souza Lima", cpf: "71530492823", dataNascimento: dataISO(-6 * 365) } }),
    agendado("us30-6", "mesa1", "s2", "noite"),
    agendado("us30-7", "mesa3", "s4", "noite"),
  ],
  fila: [
    { id: "us30-f1", socioId: "s2", data: dataISO(0), turno: "tarde", criadoEm: ontem.toISOString(), status: "aguardando" },
    { id: "us30-f2", socioId: "s9", data: dataISO(0), turno: "tarde", criadoEm: new Date(ontem.getTime() + 6e4).toISOString(), status: "aguardando" },
  ],
}
await js(`(() => {
  const e = JSON.parse(localStorage.getItem("culturatech:estado"))
  const c = ${JSON.stringify(cenario)}
  e.socios.push({ ...e.socios.find((s) => s.id === "s3"), id: "s9", nome: "Carla Mendes Rocha", cpf: "11144477735", email: "carla@example.com" })
  e.agendamentos.push(...c.agendamentos)
  e.fila.push(...c.fila)
  localStorage.setItem("culturatech:estado", JSON.stringify(e))
})()`)
await ajustarRelogio(14, 30)
await cdp("Page.reload")
await espera(2000)
await ir("#/acompanhamento")
await espera(400)
t = await textoPrincipal()
ok(t.includes("Tarde") && t.includes("Mesa 1") && t.includes("Ana Beatriz Costa") && t.includes("Em uso"), "US30 lista do turno com sócio-leitor, mesa e situação")
ok(t.includes("Criança: Helena Souza Lima") && t.includes("Responsável: Ana Beatriz Costa"), "US30 no Espaço Kids aparece o nome da criança")
let linha = await linhaDoTurno("Lucas Ferreira Lima")
ok(linha.includes("Não compareceu") && linha.includes("Vaga transferida para Carla Mendes Rocha"), "US30 sem uso em 15 min: não compareceu e a vaga vai para a fila")
linha = await linhaDoTurno("Carla Mendes Rocha")
ok(linha.includes("Aguardando confirmação") && linha.includes("contemplado pela fila"), "US30 agendamento registrado em nome do contemplado")
ok(t.includes("Ninguém na fila de espera"), "US30 quem já tinha agendamento no dia foi ignorado e o contemplado saiu da fila")
linha = await linhaDoTurno("Helena Souza Lima")
ok(
  linha.includes("Não compareceu") && linha.includes("Vaga liberada para novo agendamento") && t.includes("Livres para agendamento: Mesa Kids 1"),
  "US30 sem fila, a vaga volta a ficar disponível",
)
ok(t.includes("Carla Mendes Rocha foi contemplado(a) pela fila de espera com a Mesa 2"), "US30 movimentações exibem a transferência da vaga")
await foto("18-acompanhamento")
// tutorial do acompanhamento de mesas
const titulosAcomp = await percorrerTutorial()
ok(titulosAcomp[0] === "Data", "'?' abre o tutorial do acompanhamento de mesas")
ok(
  ["Turno", "Espaço", "Atualizar", "Regra da tolerância", "Resumo do turno", "Agendamentos do turno", "Fila de espera do turno", "Movimentações do turno"].every(
    (p) => titulosAcomp.includes(p),
  ) && textoTutorial.includes("Registrar não comparecimento"),
  "tutorial do acompanhamento explica os filtros, a tolerância, o resumo, os agendamentos, a fila e as movimentações",
)
await foto("18b-acompanhamento-tutorial")
await clicar("Concluir")
await espera(300)
await clicar("Confirmar uso")
await espera(300)
ok((await toast()).includes("Uso confirmado: Carla"), "US30 administrador confirma o uso")
linha = await linhaDoTurno("Carla Mendes Rocha")
ok(linha.includes("Em uso") && linha.includes("vaga garantida até as 17h"), "US30 uso confirmado: em uso, com a vaga garantida até o fim do turno")

// Noite: dentro da tolerância não há registro de ausência; depois dela, o administrador registra
await ajustarRelogio(18, 5)
await cdp("Page.reload")
await espera(2000)
await ir("#/acompanhamento")
await espera(400)
linha = await linhaDoTurno("Pedro Henrique Santos")
ok(
  linha.includes("Aguardando confirmação") && !(await js("[...document.querySelectorAll('button')].some(b => b.innerText.includes('Registrar não comparecimento'))")),
  "US30 dentro da tolerância o não comparecimento não pode ser registrado",
)
await ajustarRelogio(18, 20)
await preencher("Espaço", "estudo") // nova renderização com o relógio adiantado, antes da rotina automática
await espera(300)
linha = await linhaDoTurno("Pedro Henrique Santos")
ok(linha.includes("Tolerância esgotada") && !linha.includes("Confirmar uso"), "US30 tolerância esgotada: sem confirmação de uso")
await js(`[...[...document.querySelectorAll('[aria-label="Agendamentos do turno"] li')].find(li => li.innerText.includes('Pedro Henrique Santos')).querySelectorAll('button')].find(b => b.innerText.includes('Registrar não comparecimento')).click()`)
await espera(300)
await js(`[...document.querySelectorAll('[role=dialog] button')].find(b => b.innerText.includes('Registrar não comparecimento')).click()`)
await espera(400)
ok((await toast()).includes("Sem fila de espera: a Mesa 3 está livre para novo agendamento"), "US30 não comparecimento registrado com a fila vazia")
linha = await linhaDoTurno("Pedro Henrique Santos")
t = await textoPrincipal()
ok(linha.includes("Não compareceu") && /Livres para agendamento: .*Mesa 3/.test(t), "US30 a mesa volta a ficar disponível para novo agendamento")
await foto("19-nao-comparecimento")

// Controle de acesso: o sócio-leitor não acompanha, não confirma uso nem registra ausência
await js(`localStorage.setItem("ct-teste:desvio", "0")`)
await clicar("Sair")
await espera(400)
await ir("#/entrar")
await digitar("#" + (await js("document.querySelector('input[autocomplete=username]').id")), "153.509.460-56")
await digitar("input[autocomplete=current-password]", "123456")
await js("document.querySelector('form').requestSubmit()")
await espera(800)
ok(!(await texto()).includes("Você possui pendências"), "RN11 sócio sem atraso nem multa entra sem alerta de pendências")
ok(!(await texto()).includes("Acompanhamento de Mesas"), "US30 acompanhamento fora do menu do sócio-leitor (RNF02)")
await ir("#/acompanhamento")
await espera(300)
ok(!(await js("location.hash")).includes("acompanhamento"), "US30 sócio-leitor redirecionado ao abrir o acompanhamento")
await ir("#/mesas")
await espera(300)
ok(
  !(await js("[...document.querySelectorAll('button')].some(b => /Confirmar uso|Não compareceu|Registrar não comparecimento/.test(b.innerText))")),
  "US30 sócio-leitor sem as ações de confirmar uso e registrar não comparecimento",
)
await clicar("Sair")
await espera(400)

// Sócio-leitor de 17 anos: tem conta, mas não agenda o Espaço Kids para uma criança
await ir("#/entrar")
await digitar("#" + (await js("document.querySelector('input[autocomplete=username]').id")), "861.904.237-87")
await digitar("input[autocomplete=current-password]", "123456")
await js("document.querySelector('form').requestSubmit()")
await espera(800)
await js("document.querySelector('[aria-label=Fechar]')?.click()")
await ir("#/mesas")
await clicar("Espaço Kids")
await preencher("Data", dataISO(3))
await espera(300)
t = await textoPrincipal()
ok(
  t.includes("a partir dos 18 anos podem ser responsáveis") && !t.includes("Dados da criança"),
  "sócio-leitor de 17 anos avisado de que só agenda o Espaço Kids a partir dos 18 anos",
)
await js(`[...document.querySelectorAll('button')].find(x => x.innerText.trim() === 'Agendar')?.click()`)
await espera(300)
ok((await toast()).includes("a partir dos 18 anos"), "agendamento do Espaço Kids por menor de 18 anos recusado")
await foto("20-kids-responsavel-menor")
await clicar("Sair")
await espera(400)
await ir("#/entrar")
await digitar("input[autocomplete=username]", "admin")
await digitar("input[autocomplete=current-password]", "admin123")
await js("document.querySelector('form').requestSubmit()")
await espera(800)

// Persistência
await cdp("Page.reload")
await espera(2000)
await ir("#/circulacao")
t = await texto()
ok(t.includes("Empréstimos em andamento"), "sessão e dados persistem após recarregar")

// Celular (US30)
await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
await ir("#/circulacao")
await espera(400)
const largCirc = await js("document.documentElement.scrollWidth")
ok(
  largCirc <= 390 && (await js("[...document.querySelectorAll('main li')].some(li => li.innerText.includes('Devolver'))")),
  `circulação em cartões, sem rolagem horizontal no celular (US30) [${largCirc}px]`,
)
await foto("15b-circulacao-celular")
await ir("#/mural")
await espera(400)
const larg = await js("document.documentElement.scrollWidth")
ok(larg <= 390, `layout sem rolagem horizontal no celular (RNF11) [${larg}px]`)
await digitar('input[aria-label="Buscar no mural"]', "cordel")
await espera(300)
ok(
  (await js("[...document.querySelectorAll('[aria-roledescription=slide]')].every(s => /cordel/i.test(s.innerText))")) &&
    (await js("document.querySelectorAll('[aria-roledescription=slide]').length")) > 0,
  "busca no mural filtra as publicações (US22)",
)
await digitar('input[aria-label="Buscar no mural"]', "")
await espera(300)
await foto("16-mural-celular")
// tutorial do administrador, no celular: inclui "Publicar" e o balão cabe na tela
await js(`document.querySelector(${BOTAO_AJUDA}).click()`)
await espera(600)
const passosAdmin = [await passoTutorial()]
let balaoNaTela = true
while (await clicar("Próximo")) {
  await espera(700)
  passosAdmin.push(await passoTutorial())
  balaoNaTela &&= await js(
    `(() => { const r = document.querySelector('[role=dialog]').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight })()`,
  )
}
ok(passosAdmin.includes("Publicar no mural"), "tutorial do administrador explica o botão de publicar")
ok(balaoNaTela, "balão do tutorial fica dentro da tela no celular")
await foto("16b-mural-tutorial-celular")
await clicar("Concluir")
await espera(300)
await ir("#/repositorio")
const passosRepoAdmin = await percorrerTutorial()
ok(
  passosRepoAdmin.includes("Nova pasta") && passosRepoAdmin.includes("Anexar arquivo"),
  "tutorial do administrador explica nova pasta e anexar arquivo no repositório",
)
await clicar("Concluir")
await espera(300)
await ir("#/mural")
await js("document.querySelector('[aria-label=\"Abrir menu\"]').click()")
await espera(400)
await foto("17-menu-celular")

ok(erros.length === 0, `nenhum erro no console${erros.length ? ": " + erros.slice(0, 3).join(" || ") : ""}`)

ws.close()
chrome.kill()
await espera(500)
try { rmSync(perfil, { recursive: true, force: true }) } catch {}
console.log(falhas === 0 ? "\nTodos os testes de navegador passaram." : `\n${falhas} teste(s) falharam.`)
process.exit(falhas ? 1 : 0)
