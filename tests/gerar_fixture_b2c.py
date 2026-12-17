"""Gera tests/fixtures/pacote_b2c.json com as funções do PRÓPRIO MAPI (nexus_b2c.py), com dados inventados.

    MAPI_DIR=/caminho/do/mapi5 python tests/gerar_fixture_b2c.py

A pessoa de teste é A0001 / lago-vento-pedra (a mesma do pacote de exemplo do HUB). Produtos, fluxos, números e dias são inventados: nada real.
O conteúdo passa pelas mesmas funções da publicação (coletar + montar_pacote): vem comprimido (gzip) e cifrado, como no Worker.
"""
import base64
import json
import os
import random
import sys
from datetime import date, datetime, timedelta

sys.path.insert(0, os.environ["MAPI_DIR"])
import hub  # noqa: E402
import nexus_b2c  # noqa: E402

MAT, CHAVE = "A0001", "lago-vento-pedra"
REF = date(2026, 12, 14)                                   # segunda-feira (a base costuma estar 1-2 dias atrás)
rnd = random.Random(7)

PRODUTOS = ["Banda Larga", "Voz", "IPTV", "Manobra"]
FLUXOS = [("Sem sincronismo", "Fibra rompida", "Reconfig. OLT"), ("Sem sincronismo", "Serial não associado", "Associar serial"),
          ("Baixa velocidade", "Wi-Fi saturado", "Orientação ao cliente"), ("Linha muda", "Voip desconfigurado", "Voip configurado"),
          ("Canal não funciona", "Decodificador travado", "Reset do decodificador"), ("Não navega", "Cadastro divergente", "Cadastro ajustado")]
FUNCS = [("Configuração de Rede", "SIM"), ("Configuração de Rede", "USO INCORRETO"), ("Reenvio FXS", "NÃO"), ("Sem Funcionalidade", "-"),
         ("Configuração de Rede", "UTILIZADO DEPOIS"), ("Reenvio FXS", "NÃO AGUARDOU TEMPO MÍNIMO")]
TIPOS = ["DEVIDO", "DEVIDO", "DEVIDO", "INDEVIDO", "INDEVIDO", "IMPRODUTIVO", "INDEFINIDO"]
REDES, COS, OS = ["VIVO1", "VIVO2"], ["TEL", "CTA", "SPO", "RIO"], ["Instalação", "Defeito", "Alteração"]


def combos():
    out = []
    for prod in PRODUTOS:
        for fl in FLUXOS:
            for fu in FUNCS[:4]:
                out.append((prod, fl, fu))
    return out


COMBOS = combos()


def linhas_do_dia(d):
    fator = (0.5 if d.weekday() >= 5 else 1.0) * (1 + 0.1 * ((d.toordinal() % 7) - 3) / 3)
    out = []
    for prod, fl, fu in COMBOS:
        if rnd.random() < 0.55:
            continue
        for _ in range(rnd.randint(1, 2)):
            out.append(dict(PRODUTO=prod, DEFEITO=fl[0], PROBLEMA=fl[1], SOLUCAO=fl[2], API="sem funcionalidade" if fu[1] == "-" else "api-a",
                            FUNCIONALIDADE=fu[0], FUNCIONALIDADE_MAGIC=fu[1], TIPO_OS=rnd.choice(OS), TIPO=rnd.choice(TIPOS),
                            CATEGORIA="Categoria", CATEGORIA_DETALHE=fl[2], REDE=rnd.choice(REDES), RESOLUCAO=rnd.choice(["Resolvido", "Rechamou"]),
                            CO=rnd.choice(COS), QTD_ATENDIMENTOS=max(1, int(rnd.randint(3, 40) * fator))))
            out[-1]["CG"] = rnd.randint(0, out[-1]["QTD_ATENDIMENTOS"] // 4)          # acionaram o Centro de Gerência (inventado)
    return out


def chave(l):
    return tuple(l[c] for c in nexus_b2c.CAMPOS)


linhas = []
dias = [REF - timedelta(days=i) for i in range(59, -1, -1)]
por_dia = {}
for d in dias:
    ls = linhas_do_dia(d)
    por_dia[d] = ls
    for l in ls:
        linhas.append(dict(l, PERIODO="DATA", DATA=datetime(d.year, d.month, d.day), QUANTIDADE_DIAS=1))
# meses: junho a dezembro; novembro (inteiro) e dezembro (aberto) batem com a soma dos dias; os mais antigos são maiores (inventados)
for m in range(6, 13):
    ini = date(2026, m, 1)
    do_mes = [d for d in dias if d.month == m]
    if do_mes:
        qd = len(do_mes) if m == 12 else (date(2026, m + 1, 1) - ini).days
        ls = {}
        for d in do_mes:
            for l in por_dia[d]:
                x = ls.setdefault(chave(l), dict(l, QTD_ATENDIMENTOS=0, CG=0))
                x["QTD_ATENDIMENTOS"] += l["QTD_ATENDIMENTOS"]
                x["CG"] += l["CG"]
    else:
        qd = (date(2026, m + 1, 1) - ini).days
        ls = {}
        for d in [REF - timedelta(days=i) for i in range(0, 20)]:
            for l in linhas_do_dia(d):
                x = ls.setdefault(chave(l), dict(l, QTD_ATENDIMENTOS=0, CG=0))
                x["QTD_ATENDIMENTOS"] += l["QTD_ATENDIMENTOS"]
                x["CG"] += l["CG"]
    for l in ls.values():
        linhas.append(dict(l, PERIODO="MES", DATA=datetime(2026, m, 1), QUANTIDADE_DIAS=qd))

conteudo = json.loads(json.dumps(nexus_b2c.coletar(linhas), default=str))
d = conteudo["dados"]
assert d["avisos"] == [] or all("Dias faltando" not in a for a in d["avisos"]), d["avisos"]

# totais esperados (da fonte inventada, calculados à parte do formato compacto)
def soma(periodo, filtro=lambda l: True):
    return sum(l["QTD_ATENDIMENTOS"] for l in linhas if l["PERIODO"] == periodo and filtro(l))


ultimo_mes = max(l["DATA"] for l in linhas if l["PERIODO"] == "MES")
mes_ult = [l for l in linhas if l["PERIODO"] == "MES" and l["DATA"] == ultimo_mes]
esperado = {"total_dias": soma("DATA"), "total_meses": soma("MES"), "ultimo_mes": ultimo_mes.date().isoformat(),
            "mes": {"total": sum(l["QTD_ATENDIMENTOS"] for l in mes_ult),
                    "devido": sum(l["QTD_ATENDIMENTOS"] for l in mes_ult if l["TIPO"] == "DEVIDO"),
                    "indevido": sum(l["QTD_ATENDIMENTOS"] for l in mes_ult if l["TIPO"] == "INDEVIDO"),
                    "resolvido": sum(l["QTD_ATENDIMENTOS"] for l in mes_ult if l["RESOLUCAO"] == "Resolvido"),
                    "cg": sum(l["CG"] for l in mes_ult)},
            "linhas": len(linhas), "dias": len(dias)}

salt = os.urandom(16)
pessoa = {"matricula": MAT, "salt": salt, "chave": hub.chave_do_codigo(CHAVE, salt), "push_secret": None}
pacote = nexus_b2c.montar_pacote(conteudo, [pessoa])
saida = {"hub": {"matricula": MAT, "chave": CHAVE, "salt": base64.b64encode(salt).decode(), "iter": hub.ITERACOES},
         "pacote": pacote, "esperado": conteudo, "totais": esperado}
destino = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "pacote_b2c.json")
with open(destino, "w", encoding="utf-8") as f:
    json.dump(saida, f, ensure_ascii=False, indent=1)
print("gravado:", destino, f"({len(json.dumps(pacote)) // 1024} KB cifrado, {len(linhas)} linhas)")
