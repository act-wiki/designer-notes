export interface NavItem {
  title: string;
  url: string;
}

export interface SiteConfig {
  lang: string;
  title: string;
  email: string;
  description: string;
  baseurl: string;
  url: string;
  twitterUsername: string;
  githubUsername: string;
  footer: string;
  gitLog: boolean;
  revision?: {
    maxCount?: number;
  };
  hits: {
    enabled: boolean;
  };
  nav: {
    headerPages: NavItem[];
  };
  fonts: {
    cjkCss: string;
    monoCss: string;
  };
  disqus: {
    shortname: string;
  };
  analytics: {
    gaId: string;
    clarityId: string;
  };
}

export const siteConfig: SiteConfig = {
  lang: 'zh-CN',
  title: '设计者笔记',
  email: 'jskyzero@outlook.com',
  description: "jskyzero's notes about game designer.",
  baseurl: '',
  url: 'https://design.jskyzero.com',
  twitterUsername: 'jskyzero',
  githubUsername: 'jskyzero',
  footer: 'Enjoy :)',
  gitLog: true,
  hits: {
    enabled: false, // 设置为 true 才加载访问量统计及徽标
  },
  nav: {
    headerPages: [
      { title: '/Home', url: '/' },
      { title: '/Github', url: '/github/' },
      { title: '/Resume', url: '/Resume/' },
      { title: '/Project', url: '/project/' },
    ],
  },
  fonts: {
    cjkCss: 'https://fontsapi.zeoseven.com/159/main/result.css',
    monoCss: 'https://fonts.bunny.net/css?family=jetbrains-mono:400,400i,700,700i&display=swap',
  },
  disqus: {
    shortname: 'designer-notes',
  },
  analytics: {
    gaId: 'G-V2SSPG3YGX',
    clarityId: 'jt8gmzbake',
  },
};
