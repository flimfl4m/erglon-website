// Privacy Policy, word for word from the old site's /privacy-policy/ page.
// Title: the page title. The document's own heading ("PRIVACY AND DATA PROTECTION POLICY") opens the intro in bold,
// because Markdown-lite has no headings. Numbered sections keep their numbers; section 3's numbered list is kept as
// paragraphs that carry their own numbers. Only change: info@erglon.com is a mailto: link (text unchanged).
import type { LegalDoc } from './types';

const privacy: LegalDoc = {
  title: 'Privacy Policy',
  intro: [
    '**PRIVACY AND DATA PROTECTION POLICY**',
    'This Privacy Policy describes the practices of **Erglon Group LTD** (“the Company”, “we”, “us”) regarding the processing and protection of information collected through this website in connection with user registration, the acceptance of bilateral Non-Disclosure Agreements (NDA), and the provision of digital materials.',
  ].join('\n\n'),
  sections: [
    {
      id: 'contact-details',
      heading: '1. Contact Details',
      md: [
        'If you have any questions regarding the processing of your information, you may contact us at:',
        '- **Company:** Erglon Group LTD\n- **Email:** [info@erglon.com](mailto:info@erglon.com)',
      ].join('\n\n'),
    },
    {
      id: 'information-we-collect',
      heading: '2. What Information We Collect',
      md: [
        'In order to provide you with access to specialized files and for the purpose of executing the Non-Disclosure Agreement (NDA), we collect only the following basic information:',
        '- **Individual details:** First name, last name, and business email address.\n- **Organization / Counterparty details:** Legal entity name, country of incorporation, identification number (UIC / Tax ID / Registration number), registered office and business address.',
        'We do not collect sensitive personal data (such as personal bank account details, health data, or national identification numbers).',
      ].join('\n\n'),
    },
    {
      id: 'why-we-process',
      heading: '3. Why We Process This Information',
      md: [
        'The information provided is used solely for:',
        '1. Creating a user account and providing technical access to the digital content on the website.',
        '2. Identifying and verifying the parties to the bilateral confidentiality agreement (ERGLON Mutual NDA).',
        '3. Maintaining operational and legal records regarding persons and entities granted access to protected technical documentation.',
      ].join('\n\n'),
    },
    {
      id: 'data-sharing',
      heading: '4. Data Sharing with Third Parties',
      md: [
        'We do not sell, rent, or disclose your data to third parties for marketing or promotional purposes. Data may only be accessed by:',
        '- Competent public authorities, strictly if required by applicable statutory law.',
      ].join('\n\n'),
    },
    {
      id: 'storage-and-security',
      heading: '5. Storage and Security',
      md: [
        'We implement standard industry measures to protect information, including encrypted connections (SSL/HTTPS) and restricted administrative access.',
        'Data is retained only for the period necessary to maintain your account and to perform and demonstrate compliance with obligations under the executed Non-Disclosure Agreement.',
      ].join('\n\n'),
    },
    {
      id: 'your-rights',
      heading: '6. Your Rights',
      md: [
        'As a user, you have the right at any time:',
        '- To request access to the data stored about you.\n- To request correction of inaccurate or incomplete data.\n- To request the deletion of your account, provided this does not affect the validity of existing legal agreements between the parties.',
        'Requests should be sent to the contact email address specified in Section 1.',
      ].join('\n\n'),
    },
    {
      id: 'changes',
      heading: '7. Changes to the Policy',
      md: 'Erglon Group LTD reserves the right to update these terms to reflect changes in website functionality or applicable legislation. All changes take effect immediately upon their publication on this page.',
    },
  ],
};

export default privacy;
