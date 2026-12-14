"""Leva apenas a tela Equipe atualizada para a base Android antiga (sem OTA)."""
from pathlib import Path

file = Path("src/main.jsx")
old = file.read_text()
new = Path("/tmp/fenix-main-updated.jsx").read_text()

def get_team_panel(source):
    start = source.index("function TeamPanel(")
    end = source.index("function VehicleTable(", start)
    return source[start:end]

file.write_text(old.replace(get_team_panel(old), get_team_panel(new)), encoding="utf-8")
print("Equipe atualizada; restante do aplicativo antigo preservado.")
