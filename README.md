<div align="center">

<img src="public/icon.png" alt="How is Hell" width="96">

# How is Hell

Painel desktop privado para gerenciamento de contas, análise de métricas e telemetria autorizada em uma interface moderna.

</div>

## Visão geral

O How is Hell é uma aplicação desktop local que reúne informações de perfil, analytics, tarefas, backups, Rich Presence e acompanhamento de eventos autorizados em um único painel. A interface foi organizada para priorizar a visão geral da conta, a navegação por contexto e a atualização contínua dos dados exibidos.

## Recursos

| Área | Recursos principais |
|:--|:--|
| **Visão Geral** | Status da conexão, contas carregadas, quantidade de amigos, servidores, tarefas e atividade recente. |
| **Perfil** | Dados públicos da conta selecionada, avatar, banner, badges e informações de assinatura quando disponíveis. |
| **Mensagens** | Ferramentas de organização e limpeza disponíveis no projeto, com progresso e notificações em tempo real. |
| **Conta** | Gerenciamento de amigos, servidores, clonagem e coleta de ícones, agrupados em uma única seção. |
| **Calls** | Operações de voz já existentes no projeto, com acompanhamento de tarefas e estado da conexão. |
| **OSINT** | Painel de telemetria, perfis acompanhados, sessões e eventos em tempo real, sempre limitado a acessos autorizados. |
| **Sistema** | Rich Presence, configurações, tarefas, terminal e comandos auxiliares. |

## Atualização de contas

Os dados da conta ativa são atualizados automaticamente em segundo plano. Alterações de nome, username, avatar e informações de perfil são refletidas no painel sem exigir desconectar e conectar novamente a conta.

## Desenvolvimento

```bash
npm install
npm run dev
```

Para validar a build web:

```bash
npm run build
```

Para gerar a aplicação Electron:

```bash
npm run build:electron
```

## Acesso

Painel privado de uso restrito. A distribuição é controlada e não há cadastro público — o acesso é entregue apenas a contas autorizadas.

## Licença

Consulte o arquivo [LICENSE](LICENSE) para os termos de distribuição.

<div align="center">

Desenvolvido para uso privado e autorizado.

</div>
