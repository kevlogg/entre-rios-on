export type NewsBadgeVariant = 'solid' | 'soft';

interface CategoryStylePair {
  solid: string;
  soft: string;
}

const CATEGORY_STYLE_RULES: Array<{ test: (norm: string) => boolean; styles: CategoryStylePair }> = [
  {
    test: (norm) => norm.includes('policial') || norm.includes('seguridad'),
    styles: {
      solid: 'bg-rose-600 text-white',
      soft: 'bg-rose-100 text-rose-800',
    },
  },
  {
    test: (norm) => norm.includes('polít') || norm.includes('polit'),
    styles: {
      solid: 'bg-sky-700 text-white',
      soft: 'bg-sky-100 text-sky-800',
    },
  },
  {
    test: (norm) => norm.includes('clima'),
    styles: {
      solid: 'bg-amber-500 text-white',
      soft: 'bg-amber-100 text-amber-800',
    },
  },
  {
    test: (norm) => norm.includes('sociedad'),
    styles: {
      solid: 'bg-teal-600 text-white',
      soft: 'bg-teal-100 text-teal-800',
    },
  },
  {
    test: (norm) => norm.includes('internacional'),
    styles: {
      solid: 'bg-indigo-600 text-white',
      soft: 'bg-indigo-100 text-indigo-800',
    },
  },
  {
    test: (norm) => norm.includes('deport'),
    styles: {
      solid: 'bg-emerald-600 text-white',
      soft: 'bg-emerald-100 text-emerald-800',
    },
  },
  {
    test: (norm) => norm.includes('gastro'),
    styles: {
      solid: 'bg-orange-600 text-white',
      soft: 'bg-orange-100 text-orange-800',
    },
  },
  {
    test: (norm) => norm.includes('cultur'),
    styles: {
      solid: 'bg-purple-600 text-white',
      soft: 'bg-purple-100 text-purple-800',
    },
  },
  {
    test: (norm) => norm.includes('festiv'),
    styles: {
      solid: 'bg-pink-600 text-white',
      soft: 'bg-pink-100 text-pink-800',
    },
  },
  {
    test: (norm) => norm.includes('turis'),
    styles: {
      solid: 'bg-cyan-600 text-white',
      soft: 'bg-cyan-100 text-cyan-800',
    },
  },
  {
    test: (norm) => norm.includes('emprend') || norm.includes('econom'),
    styles: {
      solid: 'bg-[#0047BA] text-white',
      soft: 'bg-blue-100 text-[#0047BA]',
    },
  },
];

const DEFAULT_CATEGORY_STYLE: CategoryStylePair = {
  solid: 'bg-slate-700 text-white',
  soft: 'bg-slate-100 text-slate-800',
};

/**
 * Returns distinct Tailwind color classes for each news/note category badge
 * so categories can be told apart at a glance across the portal.
 */
export function getNewsCategoryBadgeClasses(
  category: string | null | undefined,
  variant: NewsBadgeVariant = 'solid'
): string {
  const norm = (category || '').toLowerCase();
  const matched = CATEGORY_STYLE_RULES.find((rule) => rule.test(norm));
  const styles = matched ? matched.styles : DEFAULT_CATEGORY_STYLE;
  return styles[variant];
}
