import type { DbAdapter } from './adapter.ts';

interface DemoCategory {
  id: string;
  name: string;
  slug: string;
  icon: string;
  color: string;
  description: string;
  sortOrder: number;
}

interface DemoPlatform {
  id: string;
  name: string;
  url: string;
  domain: string;
  icon: string;
  color: string;
  categoryId: string;
  description: string;
  sortOrder: number;
}

const DEMO_CATEGORIES: DemoCategory[] = [
  {
    id: 'cat-demo-produtividade',
    name: 'Produtividade',
    slug: 'produtividade',
    icon: 'layers',
    color: '#F4F4F5',
    description: '[Demonstrativo] Ferramentas de documentação, notas e organização editáveis.',
    sortOrder: 1,
  },
  {
    id: 'cat-demo-desenvolvimento',
    name: 'Desenvolvimento',
    slug: 'desenvolvimento',
    icon: 'terminal',
    color: '#D4D4D8',
    description: '[Demonstrativo] Repositórios de código, design e monitoramento editáveis.',
    sortOrder: 2,
  },
  {
    id: 'cat-demo-operacoes',
    name: 'Operações & Gestão',
    slug: 'operacoes-gestao',
    icon: 'briefcase',
    color: '#A1A1AA',
    description: '[Demonstrativo] Quadros de projetos e acompanhamento operacional editáveis.',
    sortOrder: 3,
  },
  {
    id: 'cat-demo-comunicacao',
    name: 'Comunicação',
    slug: 'comunicacao',
    icon: 'message-square',
    color: '#71717A',
    description: '[Demonstrativo] Canais corporativos e mensageria editáveis.',
    sortOrder: 4,
  },
];

const DEMO_PLATFORMS: DemoPlatform[] = [
  {
    id: 'plat-demo-github',
    name: 'GitHub',
    url: 'https://github.com',
    domain: 'github.com',
    icon: 'https://github.githubassets.com/favicons/favicon.svg',
    color: '#18181B',
    categoryId: 'cat-demo-desenvolvimento',
    description: '[Demonstrativo] Controle de versão, pull requests e repositórios de código.',
    sortOrder: 1,
  },
  {
    id: 'plat-demo-notion',
    name: 'Notion',
    url: 'https://www.notion.so',
    domain: 'notion.so',
    icon: 'https://www.notion.so/images/favicon.ico',
    color: '#27272A',
    categoryId: 'cat-demo-produtividade',
    description: '[Demonstrativo] Base de conhecimento, documentos e wikis internas.',
    sortOrder: 2,
  },
  {
    id: 'plat-demo-figma',
    name: 'Figma',
    url: 'https://www.figma.com',
    domain: 'figma.com',
    icon: 'https://static.figma.com/app/icon/1/favicon.png',
    color: '#18181B',
    categoryId: 'cat-demo-desenvolvimento',
    description: '[Demonstrativo] Prototipação de interfaces e sistemas de design.',
    sortOrder: 3,
  },
  {
    id: 'plat-demo-trello',
    name: 'Trello',
    url: 'https://trello.com',
    domain: 'trello.com',
    icon: 'https://trello.com/favicon.ico',
    color: '#27272A',
    categoryId: 'cat-demo-operacoes',
    description: '[Demonstrativo] Quadros kanban para gestão de fluxos e entregas.',
    sortOrder: 4,
  },
  {
    id: 'plat-demo-slack',
    name: 'Slack',
    url: 'https://slack.com',
    domain: 'slack.com',
    icon: 'https://a.slack-edge.com/80588/marketing/img/meta/favicon-32.png',
    color: '#18181B',
    categoryId: 'cat-demo-comunicacao',
    description: '[Demonstrativo] Comunicação em tempo real por canais de equipe.',
    sortOrder: 5,
  },
  {
    id: 'plat-demo-linear',
    name: 'Linear',
    url: 'https://linear.app',
    domain: 'linear.app',
    icon: 'https://linear.app/favicon.ico',
    color: '#27272A',
    categoryId: 'cat-demo-operacoes',
    description: '[Demonstrativo] Planejamento de sprints e rastreamento de tarefas.',
    sortOrder: 6,
  },
];

export function seedDemoCatalog(db: DbAdapter): void {
  const existingCategoryCount = db.get<{ total: number }>('SELECT COUNT(*) AS total FROM categories');
  const existingPlatformCount = db.get<{ total: number }>('SELECT COUNT(*) AS total FROM platforms');

  if ((existingCategoryCount?.total ?? 0) > 0 || (existingPlatformCount?.total ?? 0) > 0) {
    return;
  }

  const now = new Date().toISOString();

  db.transaction(() => {
    for (const cat of DEMO_CATEGORIES) {
      db.run(
        `INSERT INTO categories (id, name, slug, icon, color, description, sort_order, is_demo, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, ?)`,
        [cat.id, cat.name, cat.slug, cat.icon, cat.color, cat.description, cat.sortOrder, now, now]
      );
    }

    for (const plat of DEMO_PLATFORMS) {
      db.run(
        `INSERT INTO platforms (id, name, url, domain, icon, color, category_id, description, open_mode, sort_order, status, owner_user_id, is_global, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'INTERNAL_WEBVIEW', ?, 'ACTIVE', NULL, 1, 1, ?, ?)`,
        [
          plat.id,
          plat.name,
          plat.url,
          plat.domain,
          plat.icon,
          plat.color,
          plat.categoryId,
          plat.description,
          plat.sortOrder,
          now,
          now,
        ]
      );
    }
  });
}
