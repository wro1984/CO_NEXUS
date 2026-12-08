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
import hub  # noqa: E402
import nexus_app  # noqa: E402

MAT, CHAVE = "A0001", "lago-vento-pedra"
AGORA = datetime(2026, 12, 8, 14, 20)          # terça-feira
rnd = random.Random(42)

SOLUCOES = {"bl": [("Abertura TA", 30), ("Reset remoto", 22), ("Reconfiguração ONT", 14), ("Orientação ao cliente", 9), ("Troca de porta", 4)],
            "iptv": [("Reset do decodificador", 8), ("Abertura TA", 5), ("Orientação ao cliente", 3)],
            "voz": [("Reconfiguração de linha", 6), ("Abertura TA", 4)]}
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
                    out.append({"grupo": g, "solucao": s, "q": q, "n": n})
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
            "solucao": dia_linhas(AGORA.date(), 1.05, nexus_app.quarto_de(AGORA)),
            "magic": [{"h": h, "status": s, "n": n} for h in range(6, 15) for s, n in
                      (("Magic Utilizado", 30 + h), ("Não Utilizou Magic", 8 + h % 4), ("Em Enriquecimento", 2 if h >= 13 else 0))],
        }[chave]


class DbHist:
    def __init__(self, hist, dias):
        self.hist, self.dias = hist, dias

    def execute_query(self, q, p=None):
        if nexus_app.TB_DIAS in q:
            return [{"dia": d, "linhas": 1, "pons": 1, "carregado_em": d + timedelta(days=2)} for d in self.dias]
        if "FILTER (WHERE q <= %s)" in q:
            quarto, ini = p
            out = {}
            for d, qq, g, s, n in self.hist:
                r = out.setdefault((d, g, s), {"dia": d, "grupo": g, "solucao": s, "dia_total": 0, "ate": 0})
                r["dia_total"] += n
                r["ate"] += n if qq <= quarto else 0
            return list(out.values())
        if "q / 4 AS h" in q:
            dias, out = set(p[0]), {}
            for d, qq, g, s, n in self.hist:
                if d in dias:
                    r = out.setdefault((d, g, s, qq // 4), {"dia": d, "grupo": g, "solucao": s, "h": qq // 4, "n": 0})
                    r["n"] += n
            return list(out.values())
        return []


dias = [d for d in nexus_app.janela(AGORA.date()) if d.weekday() != 6 or d.day % 2]      # alguns domingos sem carga
hist = []
for d in dias:
    fator = (0.55 if d.weekday() >= 5 else 1.0) * (1 + 0.15 * ((d.toordinal() % 9) - 4) / 4)
    hist += [(d, x["q"], x["grupo"], x["solucao"], x["n"]) for x in dia_linhas(d, fator)]

c = nexus_app.montar_hoje(Consultas(), AGORA)
hoje_horas = c.pop("_hoje_horas")
c["hist"] = nexus_app.montar_hist(DbHist(hist, dias), "mapi", hoje_horas, AGORA)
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
