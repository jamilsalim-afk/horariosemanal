/* =====================================================
   rad.js — RELATÓRIO DE CARGA HORÁRIA SEMANAL (RAD)

   Seleciona-se o PROFESSOR e o SEMESTRE (1 ou 2) e o
   sistema calcula, a partir da BASE_GERAL (Integrado +
   Superior):

   • aulas por semana (Integrado / Superior / Total)
   • dias trabalhados em cada semana
   • total de aulas no semestre (e por modalidade)
   • média semanal de aulas (para a declaração da RAD)

   Regras de contagem (as mesmas do relatório "Professor"):
   • conta toda célula "DISCIPLINA - PROFESSOR" do professor
     (aulas normais, reposições [R]/[REP], extras [+] e sábados)
   • RECUPERAÇÃO [REC] e EXAME [EX] NÃO entram no total;
     aparecem em colunas separadas para conferência
   • semestre por data: 1º = 01/01 a 15/07 | 2º = 16/07 a 31/12
     (mesma divisão de CALENDARIO_RELATORIO_SUPERIOR)
   • "semanas letivas" = semanas do semestre em que houve
     qualquer aula no campus (de qualquer professor).
     Semanas em que o professor não deu aula entram com 0.
   INSTALAÇÃO (só isso):
   1) copie este arquivo para a pasta js/
   2) no index.html, logo ABAIXO da linha
        <script src="js/relatorios.js"></script>
      acrescente:
        <script src="js/rad.js"></script>

   Este arquivo NÃO exige alterar nenhum outro arquivo:
   ele mesmo cria a opção no menu de relatórios, o seletor
   de semestre, a área de resumo e o CSS necessário.
===================================================== */

const RAD_DIAS_ABREV = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

// guarda o último relatório calculado (usado pelo PDF)
let RAD_ULTIMO = null;

// -----------------------------------------------------
// Utilidades
// -----------------------------------------------------

function rad_parseData(str) {
    const [d, m, a] = (str || "").split("/");
    const dt = new Date(+a, +m - 1, +d);
    dt.setHours(0, 0, 0, 0);
    return dt;
}

function rad_formatarCurto(dt) {
    return dt.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

// 1 ou 2, a partir da data (independe do ano selecionado)
function rad_semestreDaData(str) {
    const dt = rad_parseData(str);
    const mes = dt.getMonth() + 1;
    const dia = dt.getDate();
    return (mes < 7 || (mes === 7 && dia <= 15)) ? 1 : 2;
}

// formata número com vírgula (pt-BR), sem casas se for inteiro
function rad_num(valor, casas = 2) {
    if (Number.isInteger(valor)) return String(valor);
    return valor.toLocaleString("pt-BR", {
        minimumFractionDigits: casas,
        maximumFractionDigits: casas
    });
}

// é uma célula de aula válida? (DISCIPLINA - PROFESSOR, sem bloqueados)
function rad_ehAula(valor) {
    return !!obterDisciplinaRelatorio(valor) && !!obterProfessorRelatorio(valor);
}

// -----------------------------------------------------
// Seletor de semestre
// -----------------------------------------------------

function carregarSemestresRAD() {

    const select = document.getElementById("selectSemestreRelatorio");
    if (!select) return;

    // semestre padrão = semestre de hoje
    const hoje = new Date();
    const padrao = (hoje.getMonth() + 1 < 7 ||
        (hoje.getMonth() + 1 === 7 && hoje.getDate() <= 15)) ? "1" : "2";

    select.innerHTML = `
        <option value="1">1º SEMESTRE</option>
        <option value="2">2º SEMESTRE</option>
    `;

    select.value = Relatorio.semestre || padrao;
    Relatorio.semestre = select.value;

    select.onchange = () => {
        Relatorio.semestre = select.value;
        gerarRelatorio();
    };
}

// -----------------------------------------------------
// Cálculo
// -----------------------------------------------------

function calcularRAD(professor, semestre) {

    const sem = Number(semestre);
    const profAlvo = (professor || "").toUpperCase().trim();

    // 1) semanas letivas do semestre (qualquer aula no campus)
    const semanasLetivas = new Set();

    // 2) aulas do professor
    const semanas = {};      // chave = segunda-feira (dd/mm/aaaa)
    const disciplinas = {};  // detalhamento por disciplina/turma

    const totais = {
        integrado: 0,
        superior: 0,
        total: 0,
        rec: 0,
        ex: 0,
        sabados: 0
    };

    BASE_GERAL.forEach(a => {

        if (!a.valor || !a.data) return;
        if (!rad_ehAula(a.valor)) return;
        if (rad_semestreDaData(a.data) !== sem) return;

        const inicioSemana = obterInicioSemana(a.data);
        semanasLetivas.add(inicioSemana);

        const prof = obterProfessorRelatorio(a.valor);
        if (prof.toUpperCase().trim() !== profAlvo) return;

        if (!semanas[inicioSemana]) {
            semanas[inicioSemana] = {
                dias: new Set(),
                integrado: 0,
                superior: 0,
                total: 0,
                rec: 0,
                ex: 0
            };
        }

        const s = semanas[inicioSemana];
        const tipo = classificarTipoRelatorio(a.valor);

        const disc = obterDisciplinaRelatorio(a.valor);
        const chaveDisc = `${disc}|${a.turma}|${a.modalidade}`;

        if (!disciplinas[chaveDisc]) {
            disciplinas[chaveDisc] = {
                disciplina: disc,
                turma: a.turma,
                modalidade: a.modalidade,
                total: 0,
                rec: 0,
                ex: 0
            };
        }

        if (tipo === "RECUPERAÇÃO") {
            s.rec++; totais.rec++; disciplinas[chaveDisc].rec++;
            return;
        }

        if (tipo === "EXAME") {
            s.ex++; totais.ex++; disciplinas[chaveDisc].ex++;
            return;
        }

        // aula que conta na carga horária
        s.dias.add(a.data);
        s.total++;
        totais.total++;
        disciplinas[chaveDisc].total++;

        if (a.modalidade === "INTEGRADO") {
            s.integrado++; totais.integrado++;
        } else {
            s.superior++; totais.superior++;
        }

        if (rad_parseData(a.data).getDay() === 6) totais.sabados++;
    });

    // monta as linhas semanais (inclui semanas letivas com 0 aulas)
    const linhas = ordenarDatasBR([...semanasLetivas]).map(seg => {

        const s = semanas[seg] || {
            dias: new Set(), integrado: 0, superior: 0, total: 0, rec: 0, ex: 0
        };

        const inicio = rad_parseData(seg);
        const fim = new Date(inicio);
        fim.setDate(fim.getDate() + 5); // até sábado

        const diasOrdenados = ordenarDatasBR([...s.dias]);

        return {
            semana: seg,
            periodo: `${rad_formatarCurto(inicio)} a ${rad_formatarCurto(fim)}`,
            diasTexto: diasOrdenados
                .map(d => RAD_DIAS_ABREV[rad_parseData(d).getDay()])
                .join(", ") || "—",
            qtdDias: diasOrdenados.length,
            integrado: s.integrado,
            superior: s.superior,
            total: s.total,
            rec: s.rec,
            ex: s.ex
        };
    });

    const qtdSemanasLetivas = linhas.length;
    const semanasComAula = linhas.filter(l => l.total > 0);
    const qtdSemanasComAula = semanasComAula.length;
    const totalDias = linhas.reduce((acc, l) => acc + l.qtdDias, 0);

    const resumo = {
        ...totais,
        semanasLetivas: qtdSemanasLetivas,
        semanasComAula: qtdSemanasComAula,
        diasTrabalhados: totalDias,
        mediaSemanal: qtdSemanasLetivas ? totais.total / qtdSemanasLetivas : 0,
        mediaSemanalComAula: qtdSemanasComAula ? totais.total / qtdSemanasComAula : 0,
        mediaIntegrado: qtdSemanasLetivas ? totais.integrado / qtdSemanasLetivas : 0,
        mediaSuperior: qtdSemanasLetivas ? totais.superior / qtdSemanasLetivas : 0,
        mediaDias: qtdSemanasComAula ? totalDias / qtdSemanasComAula : 0,
        primeiraSemana: linhas[0]?.semana || "",
        ultimaSemana: linhas[linhas.length - 1]?.semana || ""
    };

    const detalhamento = Object.values(disciplinas).sort((a, b) =>
        a.modalidade.localeCompare(b.modalidade, "pt-BR") ||
        a.disciplina.localeCompare(b.disciplina, "pt-BR") ||
        a.turma.localeCompare(b.turma, "pt-BR")
    );

    return { professor, semestre: sem, linhas, resumo, detalhamento };
}

// -----------------------------------------------------
// Renderização na tela
// -----------------------------------------------------

function limparResumoRAD() {
    const box = document.getElementById("resumoRAD");
    if (box) {
        box.innerHTML = "";
        box.style.display = "none";
    }
}

function gerarRelatorioRAD() {

    limparResumoRAD();
    RAD_ULTIMO = null;

    if (!Relatorio.professor || !Relatorio.semestre) return;

    const r = calcularRAD(Relatorio.professor, Relatorio.semestre);
    RAD_ULTIMO = r;

    const box = document.getElementById("resumoRAD");
    const res = r.resumo;

    if (!r.linhas.length) {
        box.style.display = "block";
        box.innerHTML = `
            <div class="relatorio-placeholder">
                Não há semanas letivas registradas no ${r.semestre}º semestre.
            </div>`;
        return;
    }

    // ---------- cards de resumo ----------
    box.style.display = "block";
    box.innerHTML = `
        <div class="rad-titulo">
            <strong>${r.professor}</strong> — ${r.semestre}º semestre de ${anoSelecionado || ""}
            <small>(semanas de ${res.primeiraSemana} a ${res.ultimaSemana})</small>
        </div>

        <div class="estatistica-cards rad-cards">
            <div class="estat-card rad-destaque">
                <span>${rad_num(res.mediaSemanal)}</span>
                <small>Média semanal de aulas<br>(base p/ RAD)</small>
            </div>
            <div class="estat-card">
                <span>${res.total}</span>
                <small>Total de aulas no semestre</small>
            </div>
            <div class="estat-card">
                <span>${res.integrado}</span>
                <small>Aulas Integrado<br>(média ${rad_num(res.mediaIntegrado)}/sem)</small>
            </div>
            <div class="estat-card">
                <span>${res.superior}</span>
                <small>Aulas Superior<br>(média ${rad_num(res.mediaSuperior)}/sem)</small>
            </div>
            <div class="estat-card">
                <span>${res.semanasLetivas}</span>
                <small>Semanas letivas<br>(${res.semanasComAula} com aula)</small>
            </div>
            <div class="estat-card">
                <span>${rad_num(res.mediaDias)}</span>
                <small>Média de dias trabalhados por semana</small>
            </div>
        </div>

        <p class="rad-nota">
            Média semanal = total de aulas ÷ semanas letivas do semestre.
            Considerando apenas as semanas em que o professor teve aula:
            <strong>${rad_num(res.mediaSemanalComAula)}</strong> aulas/semana.
            Recuperação (${res.rec}) e exame (${res.ex}) não entram no total.
        </p>
    `;

    // ---------- tabela semanal ----------
    const t1 = document.getElementById("tabelaResumoRelatorio");
    const th1 = t1.querySelector("thead");
    const tb1 = t1.querySelector("tbody");

    th1.innerHTML = `
        <tr>
            <th class="col-mes">Nº</th>
            <th class="col-texto">Semana</th>
            <th class="col-texto">Dias com aula</th>
            <th class="col-mes">Dias trab.</th>
            <th class="col-mes">Integrado</th>
            <th class="col-mes">Superior</th>
            <th class="col-mes">Total</th>
            <th class="col-mes">REC</th>
            <th class="col-mes">EX</th>
        </tr>`;

    tb1.innerHTML = r.linhas.map((l, i) => `
        <tr class="${l.total === 0 ? "rad-semana-vazia" : ""}">
            <td class="col-mes">${i + 1}</td>
            <td class="col-texto">${l.periodo}</td>
            <td class="col-texto">${l.diasTexto}</td>
            <td class="col-mes">${l.qtdDias}</td>
            <td class="col-mes">${l.integrado}</td>
            <td class="col-mes">${l.superior}</td>
            <td class="col-mes"><strong>${l.total}</strong></td>
            <td class="col-mes">${l.rec}</td>
            <td class="col-mes">${l.ex}</td>
        </tr>`).join("") + `
        <tr class="rad-linha-total">
            <td class="col-mes" colspan="3"><strong>TOTAL DO SEMESTRE</strong></td>
            <td class="col-mes">${res.diasTrabalhados}</td>
            <td class="col-mes">${res.integrado}</td>
            <td class="col-mes">${res.superior}</td>
            <td class="col-mes">${res.total}</td>
            <td class="col-mes">${res.rec}</td>
            <td class="col-mes">${res.ex}</td>
        </tr>
        <tr class="rad-linha-total">
            <td class="col-mes" colspan="3"><strong>MÉDIA SEMANAL</strong></td>
            <td class="col-mes">${rad_num(res.mediaDias)}</td>
            <td class="col-mes">${rad_num(res.mediaIntegrado)}</td>
            <td class="col-mes">${rad_num(res.mediaSuperior)}</td>
            <td class="col-mes">${rad_num(res.mediaSemanal)}</td>
            <td class="col-mes" colspan="2"></td>
        </tr>`;

    // ---------- detalhamento por disciplina ----------
    const t2 = document.getElementById("tabelaDetalhadaRelatorio");
    const th2 = t2.querySelector("thead");
    const tb2 = t2.querySelector("tbody");

    th2.innerHTML = `
        <tr>
            <th class="col-texto">Modalidade</th>
            <th class="col-texto">Disciplina</th>
            <th class="col-texto">Turma</th>
            <th class="col-mes">Aulas</th>
            <th class="col-mes">Média/sem</th>
            <th class="col-mes">REC</th>
            <th class="col-mes">EX</th>
        </tr>`;

    tb2.innerHTML = r.detalhamento.map(d => `
        <tr>
            <td class="col-texto">${d.modalidade}</td>
            <td class="col-texto">${d.disciplina}</td>
            <td class="col-texto">${d.turma}</td>
            <td class="col-mes">${d.total}</td>
            <td class="col-mes">${rad_num(res.semanasLetivas ? d.total / res.semanasLetivas : 0)}</td>
            <td class="col-mes">${d.rec}</td>
            <td class="col-mes">${d.ex}</td>
        </tr>`).join("");
}

// -----------------------------------------------------
// PDF
// -----------------------------------------------------

function exportarRelatorioRADPDF() {

    if (!RAD_ULTIMO) {
        alert("Selecione o professor e o semestre para gerar o relatório.");
        return;
    }

    const r = RAD_ULTIMO;
    const res = r.resumo;

    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF("p", "mm", "a4");

    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const verde = [46, 125, 50];

    function cabecalho() {
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(9);
        pdf.text("INSTITUTO FEDERAL DE EDUCAÇÃO, CIÊNCIA E TECNOLOGIA DE RONDÔNIA - IFRO",
            pageWidth / 2, 10, { align: "center" });
        pdf.text("CAMPUS CACOAL - Departamento de Apoio ao Ensino - DAPE",
            pageWidth / 2, 14, { align: "center" });

        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(11);
        pdf.text("RELATÓRIO DE CARGA HORÁRIA SEMANAL DE AULAS (RAD)",
            pageWidth / 2, 21, { align: "center" });

        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(9);
        pdf.text(`Professor(a): ${r.professor}   |   ${r.semestre}º Semestre de ${anoSelecionado || ""}`,
            pageWidth / 2, 27, { align: "center" });
    }

    // ---------- resumo ----------
    pdf.autoTable({
        startY: 33,
        margin: { top: 33, left: 15, right: 15, bottom: 18 },
        theme: "grid",
        head: [["RESUMO DO SEMESTRE", ""]],
        body: [
            ["Período considerado", `Semanas de ${res.primeiraSemana} a ${res.ultimaSemana}`],
            ["Semanas letivas no semestre", `${res.semanasLetivas} (${res.semanasComAula} com aula do professor)`],
            ["Total de aulas no semestre", String(res.total)],
            ["Aulas no Ensino Médio Integrado", String(res.integrado)],
            ["Aulas no Ensino Superior", String(res.superior)],
            ["Dias trabalhados no semestre", `${res.diasTrabalhados} (média de ${rad_num(res.mediaDias)} dias/semana)`],
            ["MÉDIA SEMANAL DE AULAS", rad_num(res.mediaSemanal)],
            ["Média semanal (apenas semanas com aula)", rad_num(res.mediaSemanalComAula)],
        ],
        styles: { fontSize: 9, cellPadding: 1.8 },
        headStyles: { fillColor: verde, textColor: 255, fontStyle: "bold" },
        columnStyles: { 0: { cellWidth: 85, fontStyle: "bold" } },
        didParseCell: d => {
            if (d.section === "body" && d.row.index === 6) {
                d.cell.styles.fillColor = [232, 245, 233];
                d.cell.styles.fontStyle = "bold";
            }
        },
        didDrawPage: cabecalho
    });

    // ---------- semanas ----------
    const corpoSemanas = r.linhas.map((l, i) => [
        i + 1, l.periodo, l.diasTexto, l.qtdDias, l.integrado, l.superior, l.total
    ]);

    corpoSemanas.push(
        [{ content: "TOTAL DO SEMESTRE", colSpan: 3 }, res.diasTrabalhados, res.integrado, res.superior, res.total],
        [{ content: "MÉDIA SEMANAL", colSpan: 3 }, rad_num(res.mediaDias), rad_num(res.mediaIntegrado), rad_num(res.mediaSuperior), rad_num(res.mediaSemanal)]
    );

    const totalLinhasSemana = r.linhas.length;

    pdf.autoTable({
        startY: pdf.lastAutoTable.finalY + 6,
        margin: { top: 33, left: 15, right: 15, bottom: 18 },
        theme: "grid",
        head: [["Nº", "Semana", "Dias com aula", "Dias trab.", "Integrado", "Superior", "Total"]],
        body: corpoSemanas,
        styles: { fontSize: 8, cellPadding: 1.4, halign: "center", valign: "middle" },
        headStyles: { fillColor: verde, textColor: 255, fontStyle: "bold" },
        columnStyles: {
            0: { cellWidth: 10 },
            1: { cellWidth: 32, halign: "left" },
            2: { halign: "left" }
        },
        didParseCell: d => {
            if (d.section !== "body") return;
            if (d.row.index >= totalLinhasSemana) {
                d.cell.styles.fontStyle = "bold";
                d.cell.styles.fillColor = [232, 245, 233];
            } else if (r.linhas[d.row.index].total === 0) {
                d.cell.styles.textColor = [150, 150, 150];
            }
        },
        didDrawPage: cabecalho
    });

    // ---------- detalhamento ----------
    pdf.autoTable({
        startY: pdf.lastAutoTable.finalY + 6,
        margin: { top: 33, left: 15, right: 15, bottom: 18 },
        theme: "grid",
        head: [["Modalidade", "Disciplina", "Turma", "Aulas", "Média/sem"]],
        body: r.detalhamento.map(d => [
            d.modalidade, d.disciplina, d.turma, d.total,
            rad_num(res.semanasLetivas ? d.total / res.semanasLetivas : 0)
        ]),
        styles: { fontSize: 8, cellPadding: 1.4, valign: "middle" },
        headStyles: { fillColor: verde, textColor: 255, fontStyle: "bold" },
        columnStyles: {
            0: { cellWidth: 24 },
            3: { cellWidth: 16, halign: "center" },
            4: { cellWidth: 20, halign: "center" }
        },
        didDrawPage: cabecalho
    });

    // ---------- observações + assinatura ----------
    let y = pdf.lastAutoTable.finalY + 8;
    if (y > pageHeight - 55) { pdf.addPage(); cabecalho(); y = 40; }

    pdf.setFontSize(7.5);
    pdf.setFont("helvetica", "italic");
    const obs = pdf.splitTextToSize(
        "Observações: contabilizadas as aulas registradas no horário semanal (inclusive reposições, " +
        "aulas extras e sábados letivos). Recuperações e exames não compõem o total" +
        (res.rec || res.ex ? ` (REC: ${res.rec} | EX: ${res.ex}).` : ".") +
        " Média semanal = total de aulas ÷ semanas letivas do semestre.",
        pageWidth - 30
    );
    pdf.text(obs, 15, y);
    y += obs.length * 3.5 + 18;

    const hoje = new Date().toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric" });
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.text(`Cacoal - RO, ${hoje}.`, pageWidth / 2, y, { align: "center" });

    y += 18;
    pdf.line(pageWidth / 2 - 45, y, pageWidth / 2 + 45, y);
    pdf.text("Departamento de Apoio ao Ensino - DAPE", pageWidth / 2, y + 5, { align: "center" });

    // ---------- rodapé ----------
    const total = pdf.getNumberOfPages();
    for (let i = 1; i <= total; i++) {
        pdf.setPage(i);
        pdf.setFontSize(7.5);
        pdf.setFont("helvetica", "normal");
        pdf.text("IFRO - Campus Cacoal | BR 364, Km 228, Lote 2-A | (69) 3443-2445 | dape.cacoal@ifro.edu.br",
            pageWidth / 2, pageHeight - 8, { align: "center" });
        pdf.text(`Página ${i} de ${total}`, pageWidth - 15, pageHeight - 8, { align: "right" });
    }

    const nomeArq = r.professor.normalize("NFD").replace(/[̀-ͯ]/g, "")
        .replace(/[^A-Za-z0-9]+/g, "_").toUpperCase();

    pdf.save(`RAD_${nomeArq}_${r.semestre}SEM_${anoSelecionado || ""}.pdf`);
}


// =====================================================
// INTEGRAÇÃO AUTOMÁTICA COM A ABA "RELATÓRIOS"
// (estende as funções do relatorios.js sem editá-lo)
// =====================================================

(function instalarRelatorioRAD() {

    // ---------- CSS ----------
    const css = document.createElement("style");
    css.textContent = `
      .rad-titulo{margin:10px 20px 0;font-size:16px;color:var(--text);}
      .rad-titulo small{color:var(--text-secondary,#777);font-size:13px;margin-left:6px;}
      .rad-cards .estat-card span{font-size:28px;}
      .rad-cards .rad-destaque{border:2px solid #2e7d32;}
      .rad-nota{margin:0 20px 15px;font-size:12px;color:var(--text-secondary,#777);}
      #tabelaResumoRelatorio tr.rad-semana-vazia td{opacity:.5;}
      #tabelaResumoRelatorio tr.rad-linha-total td{font-weight:bold;background:#e8f5e9 !important;color:#1b5e20;}
    `;
    document.head.appendChild(css);

    // ---------- elementos da tela ----------
    const tipo = document.getElementById("selectTipoRelatorio");
    if (tipo && !tipo.querySelector('option[value="rad"]')) {
        tipo.insertAdjacentHTML("beforeend",
            '<option value="rad">Carga Horária Semanal (RAD)</option>');
    }

    const selProf = document.getElementById("selectProfessorRelatorio");
    if (selProf && !document.getElementById("selectSemestreRelatorio")) {
        selProf.insertAdjacentHTML("afterend",
            '<select id="selectSemestreRelatorio" style="display:none"></select>');
    }

    const container = document.getElementById("relatorioContainer");
    if (container && !document.getElementById("resumoRAD")) {
        container.insertAdjacentHTML("afterbegin",
            '<div id="resumoRAD" style="display:none"></div>');
    }

    // ---------- extensão das funções existentes ----------
    const orig = {
        inicializar: window.inicializarRelatorio,
        gerar: window.gerarRelatorio,
        esconder: window.esconderTodosSelects,
        limpar: window.limparTabelasRelatorio,
        exportar: window.exportarRelatorioAcademicoPDF
    };

    window.esconderTodosSelects = function () {
        orig.esconder();
        const s = document.getElementById("selectSemestreRelatorio");
        if (s) s.style.display = "none";
    };

    window.limparTabelasRelatorio = function () {
        orig.limpar();
        limparResumoRAD();
    };

    window.inicializarRelatorio = function () {
        limparResumoRAD();
        RAD_ULTIMO = null;

        const t = document.getElementById("selectTipoRelatorio").value;

        if (t !== "rad") {
            orig.inicializar();
            return;
        }

        // reaproveita a preparação do tipo "professor" e acrescenta o semestre
        document.getElementById("selectTipoRelatorio").value = "professor";
        orig.inicializar();
        document.getElementById("selectTipoRelatorio").value = "rad";
        Relatorio.tipo = "rad";

        window.limparTabelasRelatorio();
        document.getElementById("selectSemestreRelatorio").style.display = "block";
        carregarSemestresRAD();
    };

    window.gerarRelatorio = function () {
        if (Relatorio.tipo === "rad") {
            window.limparTabelasRelatorio();
            gerarRelatorioRAD();
            return;
        }
        orig.gerar();
    };

    window.exportarRelatorioAcademicoPDF = function () {
        if (Relatorio.tipo === "rad") {
            exportarRelatorioRADPDF();
            return;
        }
        orig.exportar();
    };

})();
