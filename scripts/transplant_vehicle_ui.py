"""Copia somente os elementos de cadastro de veículos para a base Android estável.
O restante da aplicação pré-OTA permanece intacto.
"""
from pathlib import Path

stable_path=Path("src/main.jsx")
stable=stable_path.read_text(encoding="utf-8")
modern=Path("/tmp/fenix-modern-main.jsx").read_text(encoding="utf-8")

def part(source,start,end):
 a=source.index(start)
 b=source.index(end,a)
 return source[a:b]

def transplant(start,end):
 global stable
 original=part(stable,start,end)
 updated=part(modern,start,end)
 stable=stable.replace(original,updated,1)

# Utilitário de combustíveis, antes da função de cache local.
helper=part(modern,"const vehicleFuelChoices=","function readLocal(){")
stable=stable.replace("function readLocal(){",helper+"function readLocal(){",1)

old="const [form,setForm]=useState({plate:'',model:'',kind:'Guincho plataforma',fuel:'Diesel S500',status:'Em operação',notes:''});"
new="const [form,setForm]=useState({plate:'',model:'',kind:'Guincho plataforma',fuel:'Diesel S500',fuel_types:['Diesel S500'],status:'Em operação',notes:''});"
assert old in stable
stable=stable.replace(old,new,1)

transplant("function openNew(){setEditing(null)","async function saveFueling(e){")
stable=stable.replace(
 part(stable,"<label>Combustível principal<select","<label>Status<select"),
 part(modern,'<fieldset className="full fenix-vehicle-fuels">',"<label>Status<select"),
 1
)
transplant("function VehicleTable({","function Coming({")

stable_path.write_text(stable,encoding="utf-8")
print("Cadastro e listagem de combustíveis restaurados no APK estável, sem OTA.")
