"""Gera tests/fixtures/pacote.json com as funções do PRÓPRIO MAPI (nexus_app.py), com dados inventados.

    MAPI_DIR=/caminho/do/mapi5 python tests/gerar_fixture.py

A pessoa de teste é A0001 / lago-vento-pedra (a mesma do pacote de exemplo do HUB). Soluções, números e dias são inventados: nada real.
O conteúdo passa pelas mesmas funções da publicação (montar_hoje + montar_hist + montar_pacote).
"""
import base64
import json
import os
import random
import sys
from datetime import datetime, timedelta

sys.path.insert(0, os.environ["MAPI_DIR"])
# Indevido e Locais nascem desligados no MAPI; a fixture liga os dois para testar as telas deles
os.environ.update({"NEXUS_APP_INDEVIDO": "1", "NEXUS_APP_LOCAIS": "1"})
import hub  # noqa: E402
import nexus_app  # noqa: E402

MAT, CHAVE = "A0001", "lago-vento-pedra"
AGORA = datetime(2026, 12, 8, 14, 20)          # terça-feira
rnd = random.Random(42)

SOLUCOES = {"bl": [("Abertura TA", 30), ("Reset remoto", 22), ("Reconfiguração ONT", 14), ("Orientação ao cliente", 9), ("Troca de porta", 4)],
            "iptv": [("Reset do decodificador", 8), ("Abertura TA", 5), ("Orientação ao cliente", 3)],
            "voz": [("Reconfiguração de linha", 6), ("Abertura TA", 4)]}
# fração de indevido e de devido de cada solução (inventada; o resto fica sem classificação)
IND = {"Abertura TA": (0.12, 0.85), "Reset remoto": (0.35, 0.6), "Reconfiguração ONT": (0.08, 0.9), "Orientação ao cliente": (0.5, 0.45),
       "Troca de porta": (0.05, 0.9), "Reset do decodificador": (0.3, 0.65), "Reconfiguração de linha": (0.1, 0.85)}
PESO_HORA = [0, 0, 0, 0, 0, 0, 1, 3, 6, 9, 10, 10, 9, 8, 9, 10, 10, 9, 7, 5, 3, 2, 1, 0]


def dia_linhas(dia, fator, ate_q=95):
    out = []
    for g, sols in SOLUCOES.items():
        for s, base in sols:
            for h, p in enumerate(PESO_HORA):
                if not p:
                    continue
                n = max(0, int(round(base * fator * p / 40 + rnd.uniform(-0.6, 0.6))))
                q = h * 4 + rnd.randint(0, 3)
                if n and q <= ate_q:
                    fi, fd = IND.get(s, (0.2, 0.7))
                    ni = sum(1 for _ in range(n) if rnd.random() < fi)
                    nd = min(n - ni, sum(1 for _ in range(n) if rnd.random() < fd))
                    out.append({"grupo": g, "solucao": s, "q": q, "n": n, "ni": ni, "nd": nd})
    return out


# locais inventados: OLTs, cidades e UFs que não existem
LOCAIS = ([{"dim": "olt", "olt": f"OLT-{nome}-{i:02d}", "tab": t, "pons": p, "ult1h": h}
           for i, (nome, t, p, h) in enumerate([("AURORA", 96, 80, 6), ("BOREAL", 70, 61, 3), ("CEDRO", 64, 52, 11), ("DUNA", 51, 47, 2),
                                                ("ESTRELA", 44, 37, 4), ("FAROL", 40, 35, 1), ("GARÇA", 33, 30, 0), ("HORTO", 29, 26, 3),
                                                ("IPÊ", 25, 22, 2), ("JASMIM", 20, 19, 0), ("LAGO", 18, 15, 1), ("MANGUE", 14, 13, 9)], 1)]
          + [{"dim": "cidade", "cidade": c, "estado": u, "tab": t, "pons": p, "ult1h": h}
             for c, u, t, p, h in [("Vila Aurora", "SP", 310, 262, 21), ("Porto Boreal", "SP", 190, 160, 12), ("Campo Cedro", "MG", 150, 131, 15),
                                   ("Serra Duna", "PR", 98, 85, 5), ("Lagoa Estrela", "RJ", 77, 70, 3)]]
          + [{"dim": "estado", "estado": u, "tab": t, "pons": p, "ult1h": h}
             for u, t, p, h in [("SP", 640, 540, 40), ("MG", 260, 221, 20), ("RJ", 190, 170, 9), ("PR", 160, 140, 7), ("BA", 80, 70, 4)]])


# caminhos inventados da árvore (defeito, problema) para o pop-up do indevido
CAMINHOS = [("Sem navegação", "Equipamento desligado pelo cliente"), ("Sem navegação", "Cabo solto no ambiente do cliente"),
            ("Lentidão", "Wi-Fi do cliente congestionado"), ("Sem sinal", "Ligou no skill errado"), ("Intermitência", "Boot resolveu"),
            ("Sem navegação", "Configuração possível no Magic"), ("Lentidão", "Teste de velocidade sem cabo"), ("Sem sinal", "Endereço errado")]
HOJE = dia_linhas(AGORA.date(), 1.05, nexus_app.quarto_de(AGORA))


def indevido_linhas(linhas):
    """Divide os indevidos de cada solução de hoje em caminhos e situação do Magic (fecha com o ni do card de solução)."""
    tot = {}
    for x in linhas:
        tot[(x["grupo"], x["solucao"])] = tot.get((x["grupo"], x["solucao"]), 0) + x["ni"]
    r = random.Random(7)
    out = []
    for (g, s), ni in tot.items():
        caminhos = r.sample(CAMINHOS, r.randint(2, 7))
        for _ in range(ni):
            d, p = caminhos[min(len(caminhos) - 1, int(r.expovariate(0.6)))]
            out.append({"grupo": g, "solucao": s, "defeito": d, "problema": p, "mg": r.choices("unE", (5, 4, 1))[0].lower(), "n": 1})
    return out


class Consultas(nexus_app.Consultor):
    def __init__(self):
        super().__init__(conn=None)

    def linhas(self, chave, sql, params=None):
        return {
            "volume": [{"brutas": 1384, "unicos": 1152, "repetidos": 232, "quedas": 37, "pct_reprocessamento": 16.76}],
            "totais": [{"total": 1460, "atendimentos": 1190, "media_por_pon": 1.23, "co": 1012, "tel": 421, "vivo1": 702,
                        "vivo2": 518, "atc": 131, "fibrasil": 84, "aberto_chamado": 52}],
            "tipo": [{"manobra": 172, "voz": 96, "banda_larga": 811, "iptv": 74}],
            "crm": [{"next": 905, "sophia": 471}],
            "pons": [{"max3": 238, "anatel": 15, "max3_agora": 9}],
            "solucao": HOJE,
            "indevido": indevido_linhas(HOJE),
            "locais": LOCAIS,
            "magic": [{"h": h, "status": s, "n": n} for h in range(6, 15) for s, n in
                      (("Magic Utilizado", 30 + h), ("Não Utilizou Magic", 8 + h % 4), ("Em Enriquecimento", 2 if h >= 13 else 0))],
        }[chave]


class DbHist:
    def __init__(self, hist, dias):
        self.hist, self.dias = hist, dias

    def execute_query(self, q, p=None):
        if nexus_app.TB_DIAS in q:
            return [{"dia": d, "linhas": 1, "pons": 1, "carregado_em": d + timedelta(days=2), "versao": nexus_app.VERSAO_CARGA} for d in self.dias]
        if "FILTER (WHERE q <= %s)" in q:
            quarto, _, ini = p
            out = {}
            for d, qq, g, s, n, ni, nd in self.hist:
                r = out.setdefault((d, g, s), {"dia": d, "grupo": g, "solucao": s, "dia_total": 0, "ate": 0, "dia_ind": 0, "ate_ind": 0, "dia_dev": 0})
                r["dia_total"] += n
                r["ate"] += n if qq <= quarto else 0
                r["dia_ind"] += ni
                r["ate_ind"] += ni if qq <= quarto else 0
                r["dia_dev"] += nd
            return list(out.values())
        if "q / 4 AS h" in q:
            dias, out = set(p[0]), {}
            for d, qq, g, s, n, ni, nd in self.hist:
                if d in dias:
                    r = out.setdefault((d, g, s, qq // 4), {"dia": d, "grupo": g, "solucao": s, "h": qq // 4, "n": 0, "ni": 0})
                    r["n"] += n
                    r["ni"] += ni
            return list(out.values())
        return []


dias = [d for d in nexus_app.janela(AGORA.date()) if d.weekday() != 6 or d.day % 2]      # alguns domingos sem carga
hist = []
for d in dias:
    fator = (0.55 if d.weekday() >= 5 else 1.0) * (1 + 0.15 * ((d.toordinal() % 9) - 4) / 4)
    hist += [(d, x["q"], x["grupo"], x["solucao"], x["n"], x["ni"], x["nd"]) for x in dia_linhas(d, fator)]

c = nexus_app.montar_hoje(Consultas(), AGORA)
hoje_horas = c.pop("_hoje_horas")
hoje_horas_ind = c.pop("_hoje_horas_ind")
c["hist"] = nexus_app.montar_hist(DbHist(hist, dias), "mapi", hoje_horas, AGORA, hoje_horas_ind)
conteudo = json.loads(json.dumps(c, default=str))

salt = os.urandom(16)
pessoa = {"matricula": MAT, "salt": salt, "chave": hub.chave_do_codigo(CHAVE, salt), "push_secret": None}
pacote = nexus_app.montar_pacote(conteudo, [pessoa])
saida = {"hub": {"matricula": MAT, "chave": CHAVE, "salt": base64.b64encode(salt).decode(), "iter": hub.ITERACOES},
         "pacote": pacote, "esperado": conteudo}
destino = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "pacote.json")
with open(destino, "w", encoding="utf-8") as f:
    json.dump(saida, f, ensure_ascii=False, indent=1)
print("gravado:", destino, f"({len(json.dumps(pacote)) // 1024} KB cifrado)")
