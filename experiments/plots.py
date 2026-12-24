"""Graphiques du rapport, à partir des résultats bruts de results/ -> docs/figures/*.png
   .venv/bin/python experiments/plots.py
"""
import json
import pathlib

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

ROOT = pathlib.Path(__file__).resolve().parent.parent
RES, OUT = ROOT / "results", ROOT / "docs" / "figures"
OUT.mkdir(parents=True, exist_ok=True)
BLUE, ORANGE, INK, MUTED, GRID = "#257de0", "#f47230", "#191919", "#666666", "#e6e6e6"
plt.rcParams.update({
    "font.family": "DejaVu Sans", "font.size": 10, "text.color": INK, "axes.labelcolor": MUTED,
    "axes.edgecolor": GRID, "xtick.color": MUTED, "ytick.color": MUTED, "axes.spines.top": False,
    "axes.spines.right": False, "axes.grid": True, "grid.color": GRID, "grid.linewidth": 0.8,
    "axes.axisbelow": True, "figure.dpi": 200, "savefig.bbox": "tight", "axes.titlesize": 11,
    "axes.titleweight": "bold", "axes.titlelocation": "left",
})
load = lambda p: json.loads((RES / p).read_text()) if (RES / p).exists() else None
fr = lambda v: f"{v:,.0f}".replace(",", "\u202f")


def gas():
    d = load("gas-hardhat.json")
    if not d:
        return
    rows = d["rows"]
    n = [r["n"] for r in rows]
    ind = [int(r["individualTotal"]) for r in rows]
    bat = [int(r["batch"]) for r in rows]
    fig, ax = plt.subplots(figsize=(7, 3.8))
    ax.plot(n, ind, color=BLUE, lw=2, marker="o", ms=6, label="N émissions individuelles")
    ax.plot(n, bat, color=ORANGE, lw=2, marker="o", ms=6, label="1 émission par lot (racine de Merkle)")
    for x, y in zip(n, ind):
        ax.annotate(fr(y), (x, y), textcoords="offset points", xytext=(-6, 7), ha="right", color=INK, fontsize=9)
    ax.annotate(f"{fr(bat[-1])} (constant)", (n[-1], bat[-1]), textcoords="offset points", xytext=(0, 8), ha="right", color=INK, fontsize=9)
    ax.set_xlabel("Nombre de diplômes de la promotion (N)")
    ax.set_ylabel("Gas consommé (gasUsed)")
    ax.set_xticks(n)
    ax.yaxis.set_major_formatter(lambda v, _: f"{v / 1e6:.0f} M" if v else "0")
    ax.set_ylim(0, max(ind) * 1.12)
    ax.set_title("Gas d'émission en fonction de la taille de la promotion")
    ax.legend(frameon=False, loc="upper left")
    fig.savefig(OUT / "gas.png")
    plt.close(fig)


def strip(ax, pos, values, color):
    # tous les échantillons mesurés (légèrement décalés pour rester lisibles) + moyenne
    k = len(values)
    xs = [pos + ((i % 7) - 3) * 0.035 for i in range(k)]
    ax.scatter(xs, values, s=22, color=color, alpha=0.75, edgecolors="white", linewidths=0.6, zorder=3)
    m = sum(values) / k
    ax.hlines(m, pos - 0.28, pos + 0.28, color=INK, lw=2, zorder=4)
    ax.annotate("moy. " + f"{m:.1f} s".replace(".", ","), (pos + 0.3, m), va="center", fontsize=9, color=INK)


def consensus():
    pow_, poa = load("pow/consensus.json"), load("poa/consensus.json")
    if not (pow_ and poa):
        return
    fig, axes = plt.subplots(1, 2, figsize=(8.6, 3.8))
    for ax, key, sub, title in [
        (axes[0], "blockTime", "samplesTimestamp", "Temps entre deux blocs"),
        (axes[1], "confirmation", "samples", "Délai de confirmation d'une transaction"),
    ]:
        for pos, (d, color) in enumerate([(pow_, BLUE), (poa, ORANGE)]):
            vals = d[key][sub]
            vals = [v["seconds"] if isinstance(v, dict) else v for v in vals]
            strip(ax, pos, vals, color)
        ax.set_xticks([0, 1], ["PoW (Ethash)", "PoA (Clique)"])
        ax.set_xlim(-0.5, 1.75)
        ax.set_ylim(bottom=0)
        ax.set_ylabel("secondes")
        ax.set_title(title)
        ax.grid(axis="x", visible=False)
    fig.text(0.01, -0.03, "Un point = une mesure ; trait noir = moyenne. Une échelle par graphique.", color=MUTED, fontsize=8.5)
    fig.tight_layout()
    fig.savefig(OUT / "consensus.png")
    plt.close(fig)

    nodes = ["universite", "ministere", "verificateur"]
    fig, ax = plt.subplots(figsize=(7, 3.6))
    w = 0.36
    for i, (d, color, lab) in enumerate([(pow_, BLUE, "PoW (Ethash)"), (poa, ORANGE, "PoA (Clique)")]):
        means = [d["cpuPercent"][n]["mean"] for n in nodes]
        sds = [d["cpuPercent"][n]["sd"] for n in nodes]
        xs = [j + (i - 0.5) * (w + 0.03) for j in range(3)]
        ax.bar(xs, means, w, color=color, label=lab, yerr=sds, error_kw=dict(ecolor=INK, lw=1, capsize=3), zorder=3)
        for x, m, s in zip(xs, means, sds):
            ax.annotate(f"{m:.1f} %".replace(".", ","), (x, m + s), textcoords="offset points", xytext=(0, 4), ha="center", fontsize=9, color=INK)
    ax.set_xticks(range(3), ["Université", "Ministère", "Vérificateur"])
    ax.set_ylabel("CPU (% d'un cœur)")
    ax.set_title("Charge CPU moyenne de chaque nœud (barres d'erreur : écart-type)")
    ax.grid(axis="x", visible=False)
    ax.legend(frameon=False, loc="upper right")
    ax.set_ylim(0, max(pow_["cpuPercent"][n]["mean"] + pow_["cpuPercent"][n]["sd"] for n in nodes) * 1.3)
    fig.savefig(OUT / "cpu.png")
    plt.close(fig)


gas()
consensus()
print("figures :", sorted(p.name for p in OUT.glob("*.png")))
