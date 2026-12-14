import React from 'react';
import {
  localized,
  IdentityStore,
  Contact,
  DateUtils,
  FeatureUsageStore,
  DOMUtils,
  RegExpUtils,
  Utils,
} from 'mailspring-exports';
import { ContactProfilePhoto, SVGIcons } from 'mailspring-component-kit';
import moment from 'moment-timezone';

import ParticipantProfileDataSource from './participant-profile-data-source';

class TimeInTimezone extends React.Component<{ timeZone: string }, { tick: number }> {
  constructor(props) {
    super(props);
    this.state = { tick: 0 };
  }

  _timer: ReturnType<typeof setTimeout>;

  componentDidMount() {
    this.scheduleTick();
  }

  componentWillUnmount() {
    if (this._timer) clearInterval(this._timer);
  }

  scheduleTick = () => {
    // schedules for the next minute change each minute
    this._timer = setTimeout(
      () => {
        this.setState({ tick: this.state.tick + 1 }, this.scheduleTick);
      },
      60000 - (Date.now() % 60000)
    );
  };

  render() {
    const { timeZone } = this.props;
    const time = moment().tz(timeZone).format(DateUtils.localeTimeFormat());
    return <span title={timeZone.replace(/_/g, ' ')}>{localized('Currently %@', time)}</span>;
  }
}

interface ProfileLink {
  text: string;
  href: string;
}

const SOCIAL_SERVICES = [
  { key: 'linkedin', text: 'LinkedIn', hostname: 'www.linkedin.com' },
  { key: 'twitter', text: 'Twitter', hostname: 'twitter.com' },
  { key: 'facebook', text: 'Facebook', hostname: 'www.facebook.com' },
  { key: 'crunchbase', text: 'Crunchbase', hostname: 'www.crunchbase.com' },
];

function socialLinks(profiles: { [service: string]: any }): ProfileLink[] {
  return SOCIAL_SERVICES.filter(({ key }) => profiles[key]?.handle).map(
    ({ key, text, hostname }) => ({ text, href: `https://${hostname}/${profiles[key].handle}` })
  );
}

function withAutolinkedTags(text: string) {
  const nodes = [];
  const hashtagOrMentionRegex = RegExpUtils.hashtagOrMentionRegex();

  let remainder = text;
  let match = null;
  let count = 0;

  while ((match = hashtagOrMentionRegex.exec(remainder))) {
    // the first char of the match is whitespace, match[1] is # or @, match[2] is the tag itself.
    nodes.push(remainder.substr(0, match.index + 1));
    if (match[1] === '#') {
      nodes.push(
        <a key={count} href={`https://twitter.com/hashtag/${match[2]}`}>{`#${match[2]}`}</a>
      );
    }
    if (match[1] === '@') {
      nodes.push(<a key={count} href={`https://twitter.com/${match[2]}`}>{`@${match[2]}`}</a>);
    }
    remainder = remainder.substr(match.index + match[0].length);
    count += 1;
  }
  nodes.push(remainder);
  return nodes;
}

const IconRow = ({
  icon,
  detail,
  children,
}: {
  icon: React.ReactNode;
  detail?: React.ReactNode;
  children: React.ReactNode;
}) =>
  children ? (
    <div className="icon-row">
      {icon}
      <div className="icon-row-value selectable" dir="auto">
        {children}
        {detail && <div className="icon-row-detail">{detail}</div>}
      </div>
    </div>
  ) : null;

const LinksRow = ({ links }: { links: ProfileLink[] }) => (
  <IconRow icon={<SVGIcons.Link />}>
    {links.length > 0 &&
      links.map(({ text, href }, i) => (
        <React.Fragment key={href}>
          {i > 0 && ', '}
          <a href={href} title={href}>
            {text}
          </a>
        </React.Fragment>
      ))}
  </IconRow>
);

const MapLink = ({ location }: { location: string }) => (
  <a href={`https://maps.google.com/?q=${encodeURIComponent(location)}`}>{location}</a>
);

interface SidebarParticipantProfileProps {
  contact: Contact;
}

interface SidebarParticipantProfileState {
  trialing: boolean;
  loading: boolean;
  loaded: boolean;
  avatar?: string;
  company?: ICompany;
  person?: IPerson;
}

interface ICompany {
  name: string;
  domain: string;
  category?: {
    industry?: string;
    sector?: string;
  };
  description: string;
  location: string;
  timeZone: string;
  logo: string;
  facebook?: { handle: string };
  twitter?: { handle: string };
  linkedin?: { handle: string };
  crunchbase?: { handle: string };
  type: string;
  ticker: string;
  phone: string;
  metrics: {
    raised?: string;
    marketCap?: string;
    employees?: string;
    employeesRange?: string;
  };
}

interface IPerson {
  facebook?: { handle: string };
  twitter?: { handle: string };
  linkedin?: { handle: string };
  employment?: {
    title: string;
    name: string;
  };
  location?: string;
  bio?: string;
}

export default class SidebarParticipantProfile extends React.Component<
  SidebarParticipantProfileProps,
  SidebarParticipantProfileState
> {
  static displayName = 'SidebarParticipantProfile';

  static containerStyles = {
    order: 0,
  };

  _mounted = false;

  state: SidebarParticipantProfileState = {
    trialing: !IdentityStore.hasProFeatures(),
    loading: IdentityStore.hasProFeatures(),
    loaded: false,
  };

  constructor(props) {
    super(props);

    const contactState = ParticipantProfileDataSource.getCache(props.contact.email);
    if (contactState) {
      this.state = Object.assign(this.state, { loaded: true }, contactState);
    }
  }

  componentDidMount() {
    this._mounted = true;

    if (this.state.loading) {
      // Wait until we know they've "settled" on this email to reduce the number of
      // requests to the contact search endpoint.
      setTimeout(this._onFindContact, 2000);
    }
  }

  componentWillUnmount() {
    this._mounted = false;
  }

  _onClickedToTry = async () => {
    try {
      await FeatureUsageStore.markUsedOrUpgrade('contact-profiles', {
        headerText: localized('All Contact Previews Used'),
        rechargeText: `${localized(
          `You can view contact profiles for %1$@ emails each %2$@ with Mailspring Basic.`
        )} ${localized('Upgrade to Pro today!')}`,
        iconUrl: 'mailspring://participant-profile/assets/ic-contact-profile-modal@2x.png',
      });
    } catch (err) {
      // user does not have access to this feature
      return;
    }
    this._onFindContact();
  };

  _onFindContact = async () => {
    if (!this._mounted) {
      return;
    }
    if (!this.state.loading) {
      this.setState({ loading: true });
    }
    ParticipantProfileDataSource.find(this.props.contact).then((result) => {
      if (!this._mounted) {
        return;
      }
      this.setState(Object.assign({ loading: false, loaded: true }, result));
    });
  };

  _onSelect = (event: React.MouseEvent<HTMLElement>) => {
    const el = event.target as HTMLElement;
    const sel = document.getSelection();
    if (el.contains(sel.anchorNode) && !sel.isCollapsed) {
      return;
    }
    const anchor = DOMUtils.findFirstTextNode(el);
    const focus = DOMUtils.findLastTextNode(el);
    if (anchor && focus && focus.data) {
      sel.setBaseAndExtent(anchor, 0, focus, focus.data.length);
    }
  };

  _renderFindCTA() {
    if (!this.state.trialing || this.state.loaded) {
      return;
    }
    if (!this.props.contact.email || Utils.likelyNonHumanEmail(this.props.contact.email)) {
      return;
    }

    return (
      <div className="profile-section find-cta">
        <p>
          {localized(
            `The contact sidebar in Mailspring Pro shows information about the people and companies you're emailing with.`
          )}
        </p>
        <div className="btn" onClick={!this.state.loading ? this._onClickedToTry : null}>
          {!this.state.loading ? localized(`Try it Now`) : localized(`Loading...`)}
        </div>
      </div>
    );
  }

  _renderCompanyInfo() {
    if (!this.state.company || !this.state.company.name) {
      return;
    }

    const {
      name,
      domain,
      category,
      description,
      location,
      timeZone,
      type,
      ticker,
      phone,
      metrics,
    } = this.state.company;

    let employees = null;
    let funding = null;

    if (metrics) {
      if (metrics.raised) {
        funding = `${localized(`Raised`)} ${(Number(metrics.raised) || 0).toLocaleString()}`;
      } else if (metrics.marketCap) {
        funding = `${localized(`Market Cap`)} $${(
          Number(metrics.marketCap) || 0
        ).toLocaleString()}`;
      }

      if (metrics.employees) {
        employees = `${(Number(metrics.employees) || 0).toLocaleString()} ${localized(
          `employees`
        )}`;
      } else if (metrics.employeesRange) {
        employees = `${metrics.employeesRange} ${localized(`employees`)}`;
      }
    }

    const ownership = {
      private: localized('Privately Held'),
      public: localized(`Stock Symbol %@`, ticker),
    }[type];
    const [firstFact, ...otherFacts] = [
      employees,
      category && (category.industry || category.sector),
      ownership,
      funding,
    ].filter(Boolean);

    const links = socialLinks(this.state.company);
    if (domain) {
      links.unshift({
        text: domain,
        href: domain.startsWith('http') ? domain : `http://${domain}`,
      });
    }
    const time = timeZone && <TimeInTimezone timeZone={timeZone} />;

    return (
      <div className="profile-section company-profile">
        <IconRow
          icon={<SVGIcons.BriefcaseOutline />}
          detail={description && withAutolinkedTags(description)}
        >
          {name}
        </IconRow>
        <LinksRow links={links} />
        <IconRow icon={<SVGIcons.People />} detail={otherFacts.join(', ')}>
          {firstFact}
        </IconRow>
        <IconRow icon={<SVGIcons.MapPin />} detail={location && time}>
          {location ? <MapLink location={location} /> : time}
        </IconRow>
        <IconRow icon={<SVGIcons.Phone />}>{phone}</IconRow>
      </div>
    );
  }

  _renderPersonInfo() {
    const { contact } = this.props;
    const { facebook, linkedin, twitter, employment, location, bio } =
      this.state.person || ({} as IPerson);
    const name = contact.fullName();
    const linkedinHandle = linkedin?.handle;

    return (
      <>
        <div className="personal-info">
          <ContactProfilePhoto
            loading={this.state.loading}
            avatar={this.state.avatar}
            contact={contact}
          />
          <div className="personal-info-text">
            <div
              className={`selectable full-name ${name === contact.email ? 'email-only' : ''}`}
              dir="auto"
              title={name}
              onClick={this._onSelect}
            >
              {name}
            </div>
            {employment && (
              <div className="selectable current-job" dir="auto">
                {[employment.title, employment.name].filter(Boolean).join(', ')}
              </div>
            )}
            {name !== contact.email && (
              <div
                className="selectable email"
                dir="auto"
                title={contact.email}
                onClick={this._onSelect}
              >
                {contact.email}
              </div>
            )}
          </div>
        </div>
        <div className="profile-section">
          <IconRow icon={<SVGIcons.AlignLeft />}>{bio && withAutolinkedTags(bio)}</IconRow>
          <IconRow icon={<SVGIcons.MapPin />}>
            {location && <MapLink location={location} />}
          </IconRow>
          <LinksRow
            links={socialLinks({
              facebook,
              twitter,
              linkedin: linkedinHandle && {
                handle: linkedinHandle.startsWith('in/') ? linkedinHandle : `in/${linkedinHandle}`,
              },
            })}
          />
        </div>
      </>
    );
  }

  render() {
    return (
      <div className="participant-profile">
        {this._renderPersonInfo()}

        {this._renderCompanyInfo()}

        {this._renderFindCTA()}
      </div>
    );
  }
}
