"""Transplanta somente o painel de médias por motorista e o destaque vermelho da Manutenção.
Mantém a base do APK estável anterior ao OTA.
"""
from pathlib import Path

path=Path('src/main.jsx')
stable=path.read_text(encoding='utf-8')
modern=Path('/tmp/fenix-modern-main.jsx').read_text(encoding='utf-8')

old_import="import DriverWorkspace from './DriverWorkspace.jsx';"
extra_import="import DriverPerformanceAdmin from './DriverPerformanceAdmin.jsx';"
assert old_import in stable and extra_import in modern and extra_import not in stable
stable=stable.replace(old_import,old_import+'\n'+extra_import,1)

old_marker='    <details className="panel fenix-fuelings-pricing'
assert old_marker in stable
assert '<DriverPerformanceAdmin client={supabase} admin={isFuelingAdmin} vehicles={vehicles}/>' in modern
stable=stable.replace(old_marker,
'    <DriverPerformanceAdmin client={supabase} admin={isFuelingAdmin} vehicles={vehicles}/>\n\n'+old_marker,1)

old_nav="className={`nav-item ${page===name?'selected':''}`} onClick={()=>{setPage(name);setMobileNav(false)}}"
new_nav="className={`nav-item ${page===name?'selected':''} ${name==='Manutenção'?'fenix-nav-maintenance':''}`} onClick={()=>{setPage(name);setMobileNav(false)}}"
assert old_nav in stable and new_nav in modern
stable=stable.replace(old_nav,new_nav,1)
path.write_text(stable,encoding='utf-8')
print('Médias por motorista e Manutenção vermelha integradas à base Android estável.')
