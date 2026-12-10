import { ShieldCheck } from 'lucide-react';
import {
  ClientActionKey,
  ClientGranularPermissions,
  ClientModuleKey,
} from '../types/apex';
import {
  CLIENT_ACTION_LIST,
  CLIENT_MODULE_LIST,
} from '../utils/governancePermissions';

interface GranularPermissionsMatrixProps {
  value: ClientGranularPermissions;
  onChange: (next: ClientGranularPermissions) => void;
}

export function GranularPermissionsMatrix({
  value,
  onChange,
}: GranularPermissionsMatrixProps) {
  const toggleModule = (modKey: ClientModuleKey, checked: boolean) => {
    onChange({
      ...value,
      modules: {
        ...value.modules,
        [modKey]: checked,
      },
    });
  };

  const toggleAction = (actKey: ClientActionKey, checked: boolean) => {
    onChange({
      ...value,
      actions: {
        ...value.actions,
        [actKey]: checked,
      },
    });
  };

  const applyPreset = (preset: 'consulta' | 'colaborativo' | 'completo') => {
    if (preset === 'consulta') {
      onChange({
        ...value,
        modules: {
          painel: true,
          cadastro: true,
          documentos: true,
          financeiro: true,
          entradas_saidas: false,
          contas_pagar: false,
          contas_receber: false,
          fornecedores: false,
          clientes: false,
          contabilidade: false,
          fiscal: true,
          pessoal: false,
          balancos: true,
          obrigacoes: true,
          relatorios: true,
          emissoes: false,
        },
        actions: {
          visualizar: true,
          cadastrar: false,
          editar: false,
          excluir: false,
          enviarDocumentos: false,
          baixarDocumentos: true,
          aprovarInformacoes: false,
          consultarRelatorios: true,
        },
      });
    } else if (preset === 'colaborativo') {
      onChange({
        ...value,
        modules: {
          painel: true,
          cadastro: true,
          documentos: true,
          financeiro: true,
          entradas_saidas: true,
          contas_pagar: true,
          contas_receber: true,
          fornecedores: true,
          clientes: true,
          contabilidade: true,
          fiscal: true,
          pessoal: true,
          balancos: true,
          obrigacoes: true,
          relatorios: true,
          emissoes: false,
        },
        actions: {
          visualizar: true,
          cadastrar: true,
          editar: true,
          excluir: false,
          enviarDocumentos: true,
          baixarDocumentos: true,
          aprovarInformacoes: true,
          consultarRelatorios: true,
        },
      });
    } else {
      onChange({
        ...value,
        modules: {
          painel: true,
          cadastro: true,
          documentos: true,
          financeiro: true,
          entradas_saidas: true,
          contas_pagar: true,
          contas_receber: true,
          fornecedores: true,
          clientes: true,
          contabilidade: true,
          fiscal: true,
          pessoal: true,
          balancos: true,
          obrigacoes: true,
          relatorios: true,
          emissoes: true,
        },
        actions: {
          visualizar: true,
          cadastrar: true,
          editar: true,
          excluir: true,
          enviarDocumentos: true,
          baixarDocumentos: true,
          aprovarInformacoes: true,
          consultarRelatorios: true,
        },
      });
    }
  };

  const enabledModulesCount = CLIENT_MODULE_LIST.filter((m) => Boolean(value.modules[m.key])).length;
  const enabledActionsCount = CLIENT_ACTION_LIST.filter((a) => Boolean(value.actions[a.key])).length;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#D8E1EE] dark:border-[#1B3050] bg-[#F6F9FD] dark:bg-[#0A162B] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-[#0E7A54] dark:text-[#34D399] shrink-0" />
          <div>
            <span className="font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              Isolamento Estrito &amp; Controle Granular:
            </span>{' '}
            <span className="text-[#4A5E7A] dark:text-[#9DB2CE]">
              {enabledModulesCount}/{CLIENT_MODULE_LIST.length} módulos · {enabledActionsCount}/
              {CLIENT_ACTION_LIST.length} ações liberadas
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => applyPreset('consulta')}
            className="rounded-lg border border-[#DCE5F2] dark:border-[#243B5E] bg-white dark:bg-[#111F36] px-2.5 py-1 text-[11px] font-bold hover:border-[#D4A437] cursor-pointer"
          >
            Somente Consulta
          </button>
          <button
            type="button"
            onClick={() => applyPreset('colaborativo')}
            className="rounded-lg border border-[#DCE5F2] dark:border-[#243B5E] bg-white dark:bg-[#111F36] px-2.5 py-1 text-[11px] font-bold hover:border-[#D4A437] cursor-pointer"
          >
            Colaborativo
          </button>
          <button
            type="button"
            onClick={() => applyPreset('completo')}
            className="rounded-lg border border-[#DCE5F2] dark:border-[#243B5E] bg-white dark:bg-[#111F36] px-2.5 py-1 text-[11px] font-bold hover:border-[#D4A437] cursor-pointer"
          >
            Autonomia Total
          </button>
        </div>
      </div>

      {/* 1. Ações Específicas */}
      <div className="space-y-2">
        <div className="text-xs font-extrabold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
          Ações Permitidas para esta Empresa
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {CLIENT_ACTION_LIST.map((action) => (
            <label
              key={action.key}
              className={`flex items-start gap-2.5 rounded-xl border p-2.5 cursor-pointer transition ${
                value.actions[action.key]
                  ? 'border-[#0E7A54]/45 bg-[#0E7A54]/6 dark:bg-[#0E7A54]/12'
                  : 'border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0E1E32]'
              }`}
            >
              <input
                type="checkbox"
                checked={Boolean(value.actions[action.key])}
                onChange={(e) => toggleAction(action.key, e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#0B1F40] dark:accent-[#D4A437]"
              />
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                  {action.label}
                </div>
                <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] leading-snug">
                  {action.description}
                </div>
              </div>
            </label>
          ))}
        </div>
      </div>

      {/* 2. Módulos Liberados Individualmente */}
      <div className="space-y-2 border-t border-[#E0E4EC] dark:border-[#1E354D] pt-3">
        <div className="text-xs font-extrabold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
          Módulos Individuais na Área do Cliente
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {CLIENT_MODULE_LIST.map((mod) => (
            <label
              key={mod.key}
              className={`flex items-start gap-2.5 rounded-xl border p-2.5 cursor-pointer transition ${
                value.modules[mod.key]
                  ? 'border-[#14366B]/40 dark:border-[#D4A437]/45 bg-[#F6F9FD] dark:bg-[#132542]'
                  : 'border-[#E0E4EC] dark:border-[#1E354D] bg-white dark:bg-[#0E1E32] opacity-80'
              }`}
            >
              <input
                type="checkbox"
                checked={Boolean(value.modules[mod.key])}
                onChange={(e) => toggleModule(mod.key, e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#0B1F40] dark:accent-[#D4A437]"
              />
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                  {mod.label}
                </div>
                <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] leading-snug">
                  {mod.description}
                </div>
              </div>
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
