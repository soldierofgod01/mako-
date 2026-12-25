// Terms of Use, word for word from the lawyer's final .docx (25 Dec 2026). Don't reword here: get a new version from him.
// "blank" runs are details still missing from his file; they show highlighted. The page must not go live while any are left.
export type Run = [text: string, kind: string]
export type Block = { t: "h"; n: string; text: string } | { t: "p"; runs: Run[] } | { t: "ul"; items: Run[][] }
export type Section = { n: string; title: string; blocks: Block[] }

export const TERMS = {
 "intro": [
  {
   "t": "p",
   "runs": [
    [
     "Effective date: ",
     ""
    ],
    [
     "[●]",
     "blank"
    ],
    [
     " | Last updated: ",
     ""
    ],
    [
     "[●]",
     "blank"
    ]
   ]
  },
  {
   "t": "p",
   "runs": [
    [
     "IMPORTANT RISK NOTICE",
     "b"
    ],
    [
     ": Mako is an informational market-data and analytics platform only. It does not provide financial, investment, trading, legal or tax advice; does not recommend or encourage cryptocurrency trading; does not execute, route, transmit or facilitate trades; and does not hold or control cryptocurrency, wallets, funds or trading accounts. Cryptocurrency and leveraged perpetual futures trading are highly speculative and may result in substantial or total loss. You are solely responsible for your decisions and actions on any third-party platform.",
     ""
    ]
   ]
  }
 ],
 "sections": [
  {
   "n": "1",
   "title": "Operator, scope and acceptance",
   "blocks": [
    {
     "t": "h",
     "n": "1.1",
     "text": "Operator"
    },
    {
     "t": "p",
     "runs": [
      [
       "Mako (\"",
       ""
      ],
      [
       "Mako",
       "b"
      ],
      [
       "\", \"",
       ""
      ],
      [
       "we",
       "b"
      ],
      [
       "\", \"",
       ""
      ],
      [
       "us",
       "b"
      ],
      [
       "\" or \"",
       ""
      ],
      [
       "our",
       "b"
      ],
      [
       "\") is operated by ",
       ""
      ],
      [
       "[full legal name]",
       "blank"
      ],
      [
       ", a ",
       ""
      ],
      [
       "[company/LLP/other entity]",
       "blank"
      ],
      [
       " incorporated/registered under the laws of ",
       ""
      ],
      [
       "[●]",
       "blank"
      ],
      [
       ", having its registered office at ",
       ""
      ],
      [
       "[●]",
       "blank"
      ],
      [
       " (\"Operator\"). These Terms of Use (\"",
       ""
      ],
      [
       "Terms",
       "b"
      ],
      [
       "\") govern makoapp.xyz, app.makoapp.xyz and related websites, applications, dashboards, features and services (the \"",
       ""
      ],
      [
       "Service",
       "b"
      ],
      [
       "\").",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "1.2",
     "text": "Acceptance"
    },
    {
     "t": "p",
     "runs": [
      [
       "By creating an account, accessing, subscribing to or using the Service, you (\"",
       ""
      ],
      [
       "User",
       "b"
      ],
      [
       "\" or \"",
       ""
      ],
      [
       "you",
       "b"
      ],
      [
       "\") agree to these Terms. If you do not agree, do not use the Service. If you use the Service for an entity, you represent that you are authorised to bind it.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "1.3",
     "text": "Electronic contract"
    },
    {
     "t": "p",
     "runs": [
      [
       "These Terms constitute an electronic record and are intended to form an electronic contract under Indian Contract Act, 1872. Your electronic acceptance, account creation or continued use after notice of revised Terms may evidence acceptance, subject to applicable law.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "1.4",
     "text": "Definitions"
    },
    {
     "t": "p",
     "runs": [
      [
       "References to \"third-party platform\" include any exchange, trading venue, protocol, wallet, broker, website or service not owned or controlled by the Operator. \"Virtual Digital Asset\" or \"VDA\" has the meaning assigned under applicable Indian law.",
       ""
      ]
     ]
    }
   ]
  },
  {
   "n": "2",
   "title": "Eligibility and lawful use",
   "blocks": [
    {
     "t": "h",
     "n": "2.1",
     "text": "Age and capacity"
    },
    {
     "t": "p",
     "runs": [
      [
       "You must be at least 18 years old, have legal capacity to enter into a binding contract and be legally permitted to access the Service from your location.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "2.2",
     "text": "Compliance"
    },
    {
     "t": "p",
     "runs": [
      [
       "You are solely responsible for determining and complying with all laws applicable to your access to the Service and any activity you independently undertake on a third-party platform. Do not use the Service in jurisdiction where doing so is prohibited or unlawful.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "2.3",
     "text": "Restricted users"
    },
    {
     "t": "p",
     "runs": [
      [
       "You must not use the Service if you are subject to applicable sanctions or if your use would cause the Operator to breach applicable law. The Operator may restrict access where reasonably necessary to comply with law, sanctions or a competent authority.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "2.4",
     "text": "Prohibited purposes"
    },
    {
     "t": "p",
     "runs": [
      [
       "You must not use the Service to facilitate or support money laundering, terrorist financing, fraud, sanctions evasion, market manipulation, dark web activities, pornography, child abuse, human trafficking or any other unlawful activity.",
       ""
      ]
     ]
    }
   ]
  },
  {
   "n": "3",
   "title": "What Mako is and is not",
   "blocks": [
    {
     "t": "h",
     "n": "3.1",
     "text": "Informational SaaS platform"
    },
    {
     "t": "p",
     "runs": [
      [
       "Mako is a software-as-a-service platform that aggregates, organises, processes and displays cryptocurrency-related market information obtained from publicly accessible and other third-party data sources. It is intended to help Users observe and study market activity, price movements, trends and related information for their own general learning and analysis.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "3.2",
     "text": "Data and features"
    },
    {
     "t": "p",
     "runs": [
      [
       "Depending on the features made available, Mako may display market data, charts, historical information, analytics, indicators, metrics, dashboards and other informational outputs relating to cryptocurrency markets and crypto perpetual futures. The Service may principally use data relating to Hyperliquid and may use other public or third-party sources.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "3.3",
     "text": "Aggregator only"
    },
    {
     "t": "p",
     "runs": [
      [
       "Mako is an information aggregator and presentation layer. It collates, organises, calculates, filters or visualises information received from third-party or open sources. Mako does not own, operate or control the underlying markets, order books, liquidity, exchanges, protocols, validators or data providers.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "3.4",
     "text": "No trading or custody"
    },
    {
     "t": "p",
     "runs": [
      [
       "Mako does not place, execute, route, transmit, amend or cancel orders or trades; buy, sell, exchange, transfer, hold, safeguard or administer cryptocurrency or VDAs; receive or hold funds, margin or collateral; operate an exchange, broker, dealer, trading venue or wallet; or control any User's exchange account or wallet. Any trade a User decides to place must be independently initiated outside Mako through a separate platform chosen by that User.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "3.5",
     "text": "No account integration"
    },
    {
     "t": "p",
     "runs": [
      [
       "Unless expressly agreed in a separate written agreement, Mako does not connect to or access your exchange account or wallet and does not request your exchange login, API keys, private keys, seed phrase or trading credentials. No Mako feature authorises Mako to act on your behalf or gives Mako control over your assets or trades.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "3.6",
     "text": "No encouragement or solicitation"
    },
    {
     "t": "p",
     "runs": [
      [
       "The display of data, indicators, charts, alerts, signals or analytics is not an invitation, solicitation, inducement, endorsement or encouragement to trade, speculate in, acquire, dispose of or hold any cryptocurrency, token, derivative or perpetual futures contract. Mako does not suggest that trading is suitable for any person.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "3.7",
     "text": "Service changes"
    },
    {
     "t": "p",
     "runs": [
      [
       "Features, sources and functionality may be modified, suspended, limited, added or withdrawn at any time, including during beta or testing. No particular feature or level of availability is guaranteed.",
       ""
      ]
     ]
    }
   ]
  },
  {
   "n": "4",
   "title": "No financial or investment advice; regulatory status",
   "blocks": [
    {
     "t": "h",
     "n": "4.1",
     "text": "No advisory relationship"
    },
    {
     "t": "p",
     "runs": [
      [
       "Mako is not a financial adviser, investment adviser, research analyst, portfolio manager, broker, dealer, certified educator, exchange or fiduciary. The Operator is not registered with SEBI or such other regulatory body as an investment adviser, research analyst, stock broker or other SEBI-regulated intermediary in connection with the Service. The Service is not represented as approved, authorised, licensed, endorsed or regulated by SEBI or any other financial-market regulator. The statement that Mako is not SEBI-registered describes its present status; it is not a representation that any activity or asset is outside the scope of Indian law or that a regulatory exemption applies. Regulatory treatment may depend on actual functionality, business model, users and applicable law. A disclaimer cannot replace any registration or compliance obligation that may apply.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "4.2",
     "text": "No personalised recommendations"
    },
    {
     "t": "p",
     "runs": [
      [
       "Mako does not assess your financial circumstances, objectives, knowledge, experience, risk tolerance, financial capacity or suitability. It does not provide personalised recommendations, price targets, entry or exit levels, position sizing, leverage recommendations, stop-loss instructions, portfolio allocation or buy/sell/hold calls.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "4.3",
     "text": "Indicators and signals"
    },
    {
     "t": "p",
     "runs": [
      [
       "Any indicator, score, signal, alert, pattern, ranking, metric, model output or automated calculation is informational only, generated from data and/or automated rules. It is not a recommendation, instruction or prediction. It may be inaccurate, incomplete, delayed, unsuitable or misleading in particular market conditions. You must not treat Mako content as the sole or primary basis for any financial or trading decision. You must independently verify information, conduct your own research and, where appropriate, obtain advice from an appropriately qualified and legally authorised professional independent of Mako.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "4.5",
     "text": "No guaranteed results"
    },
    {
     "t": "p",
     "runs": [
      [
       "Mako makes no representation that any data, indicator, strategy, signal, back-test, historical result or analytical output is accurate, complete, profitable, predictive or capable of producing any particular result. Past performance and back-tested results do not predict future results.",
       ""
      ]
     ]
    }
   ]
  },
  {
   "n": "5",
   "title": "Cryptocurrency and perpetual futures risk",
   "blocks": [
    {
     "t": "h",
     "n": "5.1",
     "text": "High risk"
    },
    {
     "t": "p",
     "runs": [
      [
       "Cryptocurrency markets are volatile and speculative and may involve rapid price movements, low liquidity, market manipulation, cyberattacks, operational failures and regulatory intervention. Leveraged perpetual futures involve additional risks and may be unsuitable for many persons. Trading on a third-party platform may result in partial or total loss of capital. Leverage may magnify gains and losses and may result in rapid liquidation, margin calls, funding payments, slippage, negative balances or losses exceeding the amount you expected to risk, depending on the product and platform.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "5.2",
     "text": "User's independent assessment"
    },
    {
     "t": "p",
     "runs": [
      [
       "You are solely responsible for assessing whether any activity is lawful and appropriate for you, understanding product and venue rules, checking fees and funding rates, and evaluating leverage, margin, liquidation and counterparty risks. Do not risk money you cannot afford to lose. Mako does not represent that cryptocurrency trading, derivatives trading, use of any particular exchange or access to any protocol is lawful, permitted or available to you in India or elsewhere. Obtain independent legal and tax advice where necessary.",
       ""
      ]
     ]
    }
   ]
  },
  {
   "n": "6",
   "title": "Third-party data; accuracy and availability",
   "blocks": [
    {
     "t": "h",
     "n": "6.1",
     "text": "Sources"
    },
    {
     "t": "p",
     "runs": [
      [
       "Market information may be obtained from public websites, APIs, blockchain networks, protocols, exchanges, data feeds and other third-party sources, including Hyperliquid. Those sources are independent of Mako and may impose their own terms and restrictions. Mako may not independently verify every item of source data. Data may be delayed, incomplete, stale, inaccurate, inconsistent, unavailable, corrupted or affected by technical errors, API limitations, network congestion, forks, protocol changes or source-provider changes. Displayed prices, volumes, open interest, funding rates, liquidation information, order-book information and other metrics may be indicative, calculated or derived and may differ from data displayed by a trading venue at the time you access it. They may not be executable prices or reflect available liquidity.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "6.2",
     "text": "No accuracy warranty"
    },
    {
     "t": "p",
     "runs": [
      [
       "The Operator does not warrant the accuracy, completeness, timeliness, availability, continuity, integrity or fitness for any purpose of third-party data or analytical outputs. You must independently verify information before acting on it. The Operator may correct, remove, suspend or change data, calculations, sources or features without prior notice.",
       ""
      ]
     ]
    }
   ]
  },
  {
   "n": "7",
   "title": "Accounts and access",
   "blocks": [
    {
     "t": "h",
     "n": "7.1",
     "text": "Email login"
    },
    {
     "t": "p",
     "runs": [
      [
       "Access is provided through an account associated with the email address you provide. The Operator may send login credentials, verification codes, magic links or authentication communications to that email address.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "7.2",
     "text": "Account security"
    },
    {
     "t": "p",
     "runs": [
      [
       "You must maintain access to your email account, keep authentication information secure and promptly notify support@makoapp.xyz of suspected unauthorised access. You are responsible for activity through your account, except to the extent caused by the Operator's breach of a non-excludable legal duty. You must not share, sell, transfer, sublicense or permit another person to use your account. You must not register using another person's email address without authority. Mako will not ask for your exchange password, wallet private key, seed phrase or API secret for ordinary account access. Never disclose these credentials to Mako or anyone claiming to represent Mako.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "7.3",
     "text": "Beta and invitations"
    },
    {
     "t": "p",
     "runs": [
      [
       "Access may be invitation-only or subject to a waitlist. Waitlist registration does not guarantee access. The Operator may approve, limit or withdraw beta access in accordance with these Terms and applicable law.",
       ""
      ]
     ]
    }
   ]
  },
  {
   "n": "8",
   "title": "Acceptable use",
   "blocks": [
    {
     "t": "p",
     "runs": [
      [
       "You must not, and must not permit another person to:",
       ""
      ]
     ]
    },
    {
     "t": "ul",
     "items": [
      [
       [
        "use the Service for any unlawful purpose or in breach of sanctions, court orders or regulatory directions;",
        ""
       ]
      ],
      [
       [
        "use information from Mako to facilitate market manipulation, wash trading, spoofing, layering, fraud, money laundering or terrorist financing;",
        ""
       ]
      ],
      [
       [
        "misrepresent Mako data or outputs as verified trading instructions, guaranteed signals, investment advice or recommendations issued by Mako;",
        ""
       ]
      ],
      [
       [
        "copy, scrape, crawl, harvest, mirror, extract, resell, redistribute or publicly display Mako data, signals, screens or analytics without written permission;",
        ""
       ]
      ],
      [
       [
        "reverse engineer, decompile, disassemble, interfere with or attempt to derive source code, algorithms or non-public aspects of the Service, except where prohibited by law;",
        ""
       ]
      ],
      [
       [
        "circumvent access controls, rate limits, security measures or subscription restrictions, introduce malicious code or interfere with Service security or performance;",
        ""
       ]
      ],
      [
       [
        "use automated means to access the Service without written permission;",
        ""
       ]
      ],
      [
       [
        "share credentials, make the Service available to unauthorised persons or use it to build a competing aggregation service; or",
        ""
       ]
      ],
      [
       [
        "infringe third-party rights or expose the Operator, users or others to legal, regulatory, security or reputational risk.",
        ""
       ]
      ]
     ]
    },
    {
     "t": "h",
     "n": "8.1",
     "text": "External trading"
    },
    {
     "t": "p",
     "runs": [
      [
       "You must not represent that Mako placed, approved, endorsed or verified any trade you independently place on a third-party platform. You are solely responsible for your accounts, orders, positions, leverage, margin, collateral, wallet activity and third-party interactions.",
       ""
      ]
     ]
    }
   ]
  },
  {
   "n": "9",
   "title": "Third-party platforms and services",
   "blocks": [
    {
     "t": "h",
     "n": "9.1",
     "text": "Independent services"
    },
    {
     "t": "p",
     "runs": [
      [
       "The Service may display or refer to third-party exchanges, protocols, websites, wallets, data providers or services. Their appearance on Mako does not mean they are owned, controlled, operated or endorsed by Mako. Your access to or use of any third-party platform is governed by that provider's terms, privacy policy, eligibility requirements and applicable law. You must review those terms independently.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "9.2",
     "text": "No third-party responsibility"
    },
    {
     "t": "p",
     "runs": [
      [
       "Mako is not responsible for the availability, security, legality, accuracy, performance, conduct, terms or services of any third party, or for transactions or losses arising from your dealings with them.",
       ""
      ]
     ]
    }
   ]
  },
  {
   "n": "10",
   "title": "Intellectual property",
   "blocks": [
    {
     "t": "h",
     "n": "10.1",
     "text": "Ownership"
    },
    {
     "t": "p",
     "runs": [
      [
       "The Service, software, interface, design, text, graphics, compilation, database structure, analytics, algorithms, indicators, features, Mako name and logo are owned by the Operator or its licensors. Third-party data remains subject to the rights and terms of its respective owners or providers. Subject to compliance with these Terms and payment of applicable fees, the Operator grants you a limited, personal, non-exclusive, non-transferable, non-sublicensable and revocable licence to access and use the Service for your own lawful informational and analytical purposes.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "10.2",
     "text": "Restrictions"
    },
    {
     "t": "p",
     "runs": [
      [
       "No ownership is transferred to you. You may not commercially exploit, reproduce, adapt, distribute or create derivative works from Mako content or technology except as expressly permitted.",
       ""
      ]
     ]
    }
   ]
  },
  {
   "n": "11",
   "title": "Fees, subscriptions and taxes",
   "blocks": [
    {
     "t": "h",
     "n": "11.1",
     "text": "Pricing"
    },
    {
     "t": "p",
     "runs": [
      [
       "Applicable plans, fees, billing periods and trial periods will be displayed or communicated before purchase and form part of these Terms. Fees are exclusive of applicable taxes, including GST, unless stated otherwise. You are responsible for taxes imposed on your purchase, other than taxes on the Operator's income.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "11.2",
     "text": "Renewal and cancellation"
    },
    {
     "t": "p",
     "runs": [
      [
       "If a plan renews automatically, the renewal frequency, amount and cancellation method will be disclosed before subscription. You may cancel using the stated method. Cancellation will ordinarily take effect at the end of the prepaid period.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "11.3",
     "text": "Refunds"
    },
    {
     "t": "p",
     "runs": [
      [
       "Except where required by law or expressly stated in the plan, fees for a commenced subscription period are non-refundable. Nothing excludes non-waivable consumer rights or remedies.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "11.4",
     "text": "Price changes"
    },
    {
     "t": "p",
     "runs": [
      [
       "Changes to future subscription prices will be notified reasonably in advance and will not apply retrospectively to a prepaid period.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "11.5",
     "text": "Beta access"
    },
    {
     "t": "p",
     "runs": [
      [
       "Beta access may be free and may be changed or discontinued. Paid access will not commence until the applicable price and terms have been disclosed.",
       ""
      ]
     ]
    }
   ]
  },
  {
   "n": "12",
   "title": "Disclaimers",
   "blocks": [
    {
     "t": "h",
     "n": "12.1",
     "text": "As-is service"
    },
    {
     "t": "p",
     "runs": [
      [
       "To the maximum extent permitted by law, the Service is provided on an \"as is\" and \"as available\" basis, without warranties, express, implied or statutory, including warranties of merchantability, fitness for a particular purpose, non-infringement, availability or error-free operation. The Operator does not warrant uninterrupted, secure, timely or error-free access, compatibility with every device or freedom from defects or harmful components. Maintenance, upgrades and third-party failures may affect availability.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "12.2",
     "text": "No financial outcome"
    },
    {
     "t": "p",
     "runs": [
      [
       "The Operator makes no warranty that use of Mako will improve trading performance, produce profits, avoid losses, identify opportunities or lead to any particular outcome.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "12.4",
     "text": "Mandatory rights"
    },
    {
     "t": "p",
     "runs": [
      [
       "Nothing in these Terms excludes or limits any right, warranty or remedy that cannot lawfully be excluded or limited under Indian law.",
       ""
      ]
     ]
    }
   ]
  },
  {
   "n": "13",
   "title": "Limitation and exclusion of liability",
   "blocks": [
    {
     "t": "h",
     "n": "13.1",
     "text": "Trading losses"
    },
    {
     "t": "p",
     "runs": [
      [
       "To the maximum extent permitted by law, the Operator and its directors, officers, employees, contractors and licensors shall not be liable for any loss, claim, liability, cost or damage arising from or relating to a trade, investment, position or transaction independently undertaken by you or another person on a third-party platform, whether or not you viewed, considered or relied on Mako data, analytics, indicators or information.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "13.2",
     "text": "Excluded losses"
    },
    {
     "t": "p",
     "runs": [
      [
       "To the maximum extent permitted by law, the Operator shall not be liable for loss of profits, revenue, anticipated savings, business opportunity, goodwill or data, or indirect, incidental, special, exemplary, punitive or consequential loss; or for liquidation, margin calls, slippage, funding costs, execution prices, missed opportunities, market movements, exchange/protocol failures, wallet compromise or third-party acts.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "13.3",
     "text": "Liability cap"
    },
    {
     "t": "p",
     "runs": [
      [
       "To the maximum extent permitted by law, the Operator's total aggregate liability arising from or relating to the Service or these Terms shall not exceed the subscription fees if any actually paid by you for the Service during the three (3) months immediately preceding the event giving rise to the claim.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "13.4",
     "text": "Exceptions"
    },
    {
     "t": "p",
     "runs": [
      [
       "The exclusions and cap shall not apply to the extent a competent court finally determines that loss resulted from the Operator's fraud, wilful misconduct or gross negligence, or to any liability that cannot lawfully be excluded or limited. This clause does not exclude liability for a statutory duty where such exclusion is prohibited.",
       ""
      ]
     ]
    }
   ]
  },
  {
   "n": "14",
   "title": "User indemnity",
   "blocks": [
    {
     "t": "h",
     "n": "14.1",
     "text": "Indemnity"
    },
    {
     "t": "p",
     "runs": [
      [
       "You shall indemnify, defend and hold harmless the Operator, its affiliates and their respective directors, officers, employees and contractors against third-party claims, proceedings, liabilities, losses, damages, penalties, costs and reasonable legal expenses arising from: (a) your breach of these Terms; (b) your unlawful, fraudulent, unauthorised or improper use of Mako; (c) your use of any third-party exchange, trading platform, wallet, account, protocol or service; (d) any trade, order, transaction or transfer initiated by you outside Mako; (e) your infringement of third-party rights; (f) your violation of law or third-party terms; or (g) your representation that Mako advised, authorised, executed, guaranteed or endorsed your activity.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "14.2",
     "text": "Unauthorised use"
    },
    {
     "t": "p",
     "runs": [
      [
       "This includes claims arising from your unauthorised access to or use of another person's cryptocurrency platform, exchange, wallet, account, API, credential or digital asset, or unlawful use of another person's identity or account.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "14.3",
     "text": "Claims process"
    },
    {
     "t": "p",
     "runs": [
      [
       "The Operator will notify you of an indemnified claim within a reasonable time. The Operator may participate in the defence and may control it where its interests are directly affected. You must not settle a claim in a manner imposing liability or an admission on the Operator without written consent.",
       ""
      ]
     ]
    }
   ]
  },
  {
   "n": "15",
   "title": "Suspension and termination",
   "blocks": [
    {
     "t": "h",
     "n": "15.1",
     "text": "User closure"
    },
    {
     "t": "p",
     "runs": [
      [
       "You may stop using the Service and request account closure by contacting support@makoapp.xyz or using account settings, where available.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "15.2",
     "text": "Suspension"
    },
    {
     "t": "p",
     "runs": [
      [
       "The Operator may suspend or restrict access where it reasonably believes you breached these Terms, the account is compromised, use is unlawful, suspension is required by law or a competent authority, or suspension is necessary to protect the Service, users or third-party sources. Where practicable, notice and an opportunity to address the issue will be provided.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "15.3",
     "text": "Termination"
    },
    {
     "t": "p",
     "runs": [
      [
       "The Operator may terminate access for material or repeated breach, unlawful use, fraud, security abuse, non-payment or discontinuation of the Service, subject to applicable law and mandatory notice or refund obligations.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "15.4",
     "text": "Effect and survival"
    },
    {
     "t": "p",
     "runs": [
      [
       "Upon termination, your licence ends and account information may be deleted in accordance with the Privacy Notice and law. Accrued rights and provisions intended by their nature to survive shall remain effective.",
       ""
      ]
     ]
    }
   ]
  },
  {
   "n": "16",
   "title": "Changes to service and terms",
   "blocks": [
    {
     "t": "h",
     "n": "16.1",
     "text": "Service changes"
    },
    {
     "t": "p",
     "runs": [
      [
       "The Operator may modify or discontinue all or part of the Service for operational, technical, security, commercial or legal reasons. Material changes affecting paid functionality will, where reasonably practicable, be notified in advance. Updated Terms will be posted with a revised effective date. Material changes will be notified by email or in-product notice where practicable. If you do not agree, stop using the Service and request account closure. Continued use after the effective date may constitute acceptance to the extent permitted by law.",
       ""
      ]
     ]
    }
   ]
  },
  {
   "n": "17",
   "title": "Governing law and disputes",
   "blocks": [
    {
     "t": "h",
     "n": "17.1",
     "text": "Applicable Law"
    },
    {
     "t": "p",
     "runs": [
      [
       "These Terms of Use are strictly governed by the laws of India.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "17.2",
     "text": "Dispute Resolution"
    },
    {
     "t": "p",
     "runs": [
      [
       "The Parties shall endeavour to resolve disputes through good-faith discussions following written notice notifying existence of disputes by either party to the other party.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "17.3",
     "text": "Jurisdiction"
    },
    {
     "t": "p",
     "runs": [
      [
       "The Courts at Mumbai, Maharashtra shall have exclusive jurisdiction to adjudicate upon the disputes between the parties.",
       ""
      ]
     ]
    }
   ]
  },
  {
   "n": "18",
   "title": "General",
   "blocks": [
    {
     "t": "h",
     "n": "18.1",
     "text": "Assignment"
    },
    {
     "t": "p",
     "runs": [
      [
       "You may not assign these Terms without consent. The Operator may assign them as part of a merger, restructuring or transfer of the Service, subject to applicable law.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "18.4",
     "text": "Independent relationship"
    },
    {
     "t": "p",
     "runs": [
      [
       "Nothing creates a partnership, joint venture, employment, agency, fiduciary or advisory relationship.",
       ""
      ]
     ]
    },
    {
     "t": "h",
     "n": "18.5",
     "text": "Contact"
    },
    {
     "t": "p",
     "runs": [
      [
       "For support, legal notices or questions, contact support@makoapp.xyz, ",
       ""
      ],
      [
       "[registered office address]",
       "blank"
      ],
      [
       ".",
       ""
      ]
     ]
    }
   ]
  }
 ]
} as { intro: Block[]; sections: Section[] }
