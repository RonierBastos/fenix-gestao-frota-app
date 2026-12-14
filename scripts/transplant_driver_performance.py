"""Transplanta somente o painel administrativo de médias por motorista.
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

path.write_text(stable,encoding='utf-8')
print('Médias por motorista integradas; menus e app do motorista preservados.')
