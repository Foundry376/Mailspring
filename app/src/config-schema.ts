import { localized } from './intl';
import DateUtils from './date-utils';

export default {
  core: {
    type: 'object',
    properties: {
      intl: {
        type: 'object',
        properties: {
          language: {
            type: 'string',
            title: 'Interface Language',
            default: '',
          },
        },
      },
      sync: {
        type: 'object',
        properties: {
          verboseUntil: {
            type: 'number',
            default: 0,
            title: localized('Enable verbose IMAP / SMTP logging'),
          },
        },
      },
      updates: {
        type: 'object',
        properties: {
          checkAutomatically: {
            type: 'boolean',
            default: true,
            title: localized('Automatically check for updates'),
          },
        },
      },
      appearance: {
        type: 'object',
        properties: {
          useSystemAccent: {
            type: 'boolean',
            default: true,
            title: localized('Use system accent color'),
          },
          adaptEmailsInDarkThemes: {
            type: 'boolean',
            default: false,
            title: localized('Adapt light emails in dark themes'),
          },
        },
      },
      workspace: {
        type: 'object',
        properties: {
          mode: {
            type: 'string',
            default: 'list',
            enum: ['split', 'list', 'splitVertical'],
          },
          systemTray: {
            type: 'boolean',
            default: true,
            title: localized('Show icon in menu bar / system tray'),
            note:
              process.platform === 'linux'
                ? localized(
                    'Needs libappindicator or libayatana-appindicator. Turning it off takes effect after a restart.'
                  )
                : undefined,
          },
          trayIconStyle: {
            type: 'string',
            default: 'blue',
            enum: ['blue', 'red', 'none'],
          },
          traySystemTheme: {
            type: 'string',
            default: 'automatic',
            enum: ['automatic', 'light', 'dark'],
          },
          showImportant: {
            type: 'boolean',
            default: true,
            title: localized('Show Gmail-style important markers (Gmail Only)'),
          },
          showUnreadForAllCategories: {
            type: 'boolean',
            default: false,
            title: localized('Show unread counts for all folders / labels'),
          },
          use24HourClock: {
            type: 'boolean',
            default: DateUtils.localeUses24HourClock(),
            title: localized('Use 24-hour clock'),
          },
          menubarStyle: {
            type: 'string',
            default: 'hamburger',
            enum: ['default', 'autohide', 'hamburger'],
          },
          interfaceZoom: {
            title: localized('Override standard interface scaling'),
            type: 'number',
            default: 1,
            advanced: true,
          },
        },
      },
      disabledPackages: {
        type: 'array',
        default: [],
        items: {
          type: 'string',
        },
      },
      themes: {
        type: 'array',
        default: ['ui-light'],
        items: {
          type: 'string',
        },
      },
      keymapTemplate: {
        type: 'string',
        default: 'Gmail',
      },
      keymapSingleKeys: {
        type: 'boolean',
        default: true,
      },
      attachments: {
        type: 'object',
        properties: {
          openFolderAfterDownload: {
            type: 'boolean',
            default: false,
            title: localized('Open containing folder after downloading attachment'),
          },
          displayFilePreview: {
            type: 'boolean',
            default: true,
            title: localized('Display thumbnail previews for attachments when available.'),
          },
          markAsFromInternet: {
            type: 'boolean',
            default: true,
            title: localized(
              'Mark attachments as downloaded from the internet (Windows security warnings)'
            ),
            platforms: ['win32'],
          },
          automaticDownload: {
            type: 'boolean',
            default: true,
            title: localized(
              'Download attachments with their messages. When off, ordinary attachments download when you open, save or preview them; inline images still load.'
            ),
          },
          // Downloaded copies only: messages and attachments stay on the server. Off by default so
          // existing offline copies are kept until the user opts in.
          retentionEnabled: {
            type: 'boolean',
            default: false,
            advanced: true,
          },
          retentionMaxGigabytes: {
            type: 'number',
            default: 5,
            advanced: true,
          },
          retentionMaxDays: {
            type: 'number',
            default: 30,
            advanced: true,
          },
        },
      },
      reading: {
        type: 'object',
        properties: {
          markAsReadDelay: {
            type: 'integer',
            default: 500,
            enum: [0, 500, 2000, -1],
            enumLabels: [
              localized('Instantly'),
              localized('After %@ Seconds', '0.5'),
              localized('After %@ Seconds', '2'),
              localized('Manually'),
            ],
            title: localized('When reading messages, mark as read'),
          },
          unreadViewReleaseReadOnNext: {
            type: 'boolean',
            default: false,
            title: localized(
              'Remove read threads from the Unread view when you open another thread'
            ),
          },
          autoloadImages: {
            type: 'boolean',
            default: true,
            title: localized('Automatically load images in viewed messages'),
          },
          detailedHeaders: {
            type: 'boolean',
            default: false,
            title: localized('Show full message headers by default'),
          },
          detailedNames: {
            type: 'boolean',
            default: false,
            title: localized('Show first and last names of all recipients'),
          },
          restrictMaxWidth: {
            type: 'boolean',
            default: false,
            title: localized('Restrict width of messages to maximize readability'),
          },
          backspaceDelete: {
            type: 'boolean',
            default: false,
            title: localized('Move to trash (not archive) on swipe / backspace'),
          },
          swipeDisabled: {
            type: 'boolean',
            default: false,
            title: localized('Disable swipe gestures on the thread list'),
          },
          descendingOrderMessageList: {
            type: 'boolean',
            default: false,
            title: localized('Display conversations in descending chronological order'),
          },
        },
      },
      composing: {
        type: 'object',
        properties: {
          html: {
            type: 'boolean',
            default: true,
            title: localized('Enable rich text and advanced editor features'),
            note: localized(
              'Many features are unavailable in plain-text mode. To create a single ' +
                'plain-text draft, hold Alt or Option while clicking Compose or Reply.'
            ),
          },
          spellcheck: {
            type: 'boolean',
            default: true,
            title: localized('Check messages for spelling'),
          },
          grammarCheck: {
            type: 'boolean',
            default: false,
            title: localized('Check messages for grammar'),
          },
          spellcheckDefaultLanguage: {
            type: 'string',
            default: '',
            enum: [
              '',
              'af',
              'bg',
              'ca',
              'cs',
              'da',
              'de',
              'el',
              'en-AU',
              'en-CA',
              'en-GB',
              'en-US',
              'es',
              'et',
              'fo',
              'fr',
              'he',
              'hi',
              'hr',
              'hu',
              'it',
              'ko',
              'lt',
              'lv',
              'nb',
              'nl',
              'pl',
              'pt',
              'pt-BR',
              'ro',
              'ru',
              'sk',
              'sl',
              'sq',
              'sr',
              'sv',
              'tr',
              'uk',
              'vi',
            ],
            enumLabels: [
              '(System Default)',
              'Afrikaans',
              'Bulgarian',
              'Catalan',
              'Czech',
              'Danish',
              'German',
              'Modern Greek',
              'English (Australia)',
              'English (Canada)',
              'English (United Kingdom)',
              'English (United States)',
              'Spanish',
              'Estonian',
              'Faroese',
              'French',
              'Hebrew',
              'Hindi',
              'Croatian',
              'Hungarian',
              'Italian',
              'Korean',
              'Lithuanian',
              'Latvian',
              'Norwegian Bokmål',
              'Dutch',
              'Polish',
              'Portuguese',
              'Portuguese (Brazil)',
              'Romanian',
              'Russian',
              'Slovak',
              'Slovenian',
              'Albanian',
              'Serbian',
              'Swedish',
              'Turkish',
              'Ukrainian',
              'Vietnamese',
            ],
            title: localized('Spellcheck language'),
            platforms: ['win32', 'linux'],
          },
        },
      },
      sending: {
        type: 'object',
        properties: {
          sounds: {
            type: 'boolean',
            default: true,
            title: localized('Message Sent Sound'),
          },
          defaultSendType: {
            type: 'string',
            default: 'send',
            enum: ['send', 'send-and-archive'],
            enumLabels: [localized('Send'), localized('Send and Archive')],
            title: localized('Default send behavior'),
          },
          defaultReplyType: {
            type: 'string',
            default: 'reply-all',
            enum: ['reply', 'reply-all'],
            enumLabels: [localized('Reply'), localized('Reply All')],
            title: localized('Default reply behavior'),
          },
          undoSend: {
            type: 'number',
            default: 5000,
            enum: [5000, 15000, 30000, 60000, 0],
            enumLabels: [
              `5 ${localized('seconds')}`,
              `15 ${localized('seconds')}`,
              `30 ${localized('seconds')}`,
              `60 ${localized('seconds')}`,
              localized('Disable'),
            ],
            title: localized('After sending, enable undo for'),
          },
        },
      },
      contacts: {
        type: 'object',
        properties: {
          findInMailDisabled: {
            type: 'array',
            default: [],
            items: {
              type: 'string', // accountIds
            },
          },
          removedSuggestions: {
            type: 'array',
            default: [],
            items: {
              type: 'string', // lowercased email addresses
            },
          },
        },
      },
      notifications: {
        type: 'object',
        properties: {
          enabled: {
            type: 'boolean',
            default: true,
            title: localized('Show notifications for new unread messages'),
          },
          enabledForCalendarAlerts: {
            type: 'boolean',
            default: true,
            title: localized('Show notifications for calendar alerts'),
          },
          enabledForRepeatedTrackingEvents: {
            type: 'boolean',
            default: true,
            title: localized('Show notifications for repeated opens / clicks'),
          },
          sounds: {
            type: 'boolean',
            default: true,
            title: localized('Play sound when receiving new mail'),
          },
          unsnoozeToTop: {
            type: 'boolean',
            default: true,
            title: localized('Resurface messages to the top of the inbox when unsnoozing'),
          },
          countBadge: {
            type: 'string',
            default: 'unread',
            enum: ['hide', 'unread', 'total'],
            enumLabels: [
              localized('Hide Badge'),
              localized('Show Unread Count'),
              localized('Show Total Count'),
            ],
            title: localized('Show badge on the app icon'),
          },
          countBadgeAllAccounts: {
            type: 'boolean',
            default: false,
            title: localized('Count unread messages in all accounts, not just the selected folder'),
          },
        },
      },
    },
  },
};
