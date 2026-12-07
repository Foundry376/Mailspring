import _ from 'underscore';
import { localized, Message } from 'mailspring-exports';
import { Observable } from 'rx-core';

export class Comparator {
  name: string;
  arrayMatchFn: any;
  fn: any;
  /** Says what's wrong with a value this comparator can't use, or returns null. */
  checkValue?: (value: string) => string | null;

  static get Default() {
    return new Comparator(
      {
        name: 'Default',
        arrayMatchFn: Array.prototype.some,
      },
      ({ actual, desired }) => _.isEqual(actual, desired)
    );
  }

  constructor(
    {
      name,
      arrayMatchFn,
      checkValue,
    }: {
      name: string;
      arrayMatchFn: typeof Array.prototype.some;
      checkValue?: Comparator['checkValue'];
    },
    fn: (args: { actual: any; desired: any }) => boolean
  ) {
    this.name = name;
    this.fn = fn;
    this.arrayMatchFn = arrayMatchFn;
    this.checkValue = checkValue;
  }

  evaluate({ actual, desired }: { actual: any; desired: any }) {
    if (actual instanceof Array) {
      return this.arrayMatchFn.call(actual, (item) => this.fn({ actual: item, desired }));
    }
    return this.fn({ actual, desired });
  }
}

const Types = {
  None: 'None',
  Enum: 'Enum',
  String: 'String',
  InputString: 'InputString',
};

export const Comparators = {
  String: {
    contains: new Comparator(
      {
        name: localized('contains'),
        arrayMatchFn: Array.prototype.some,
      },
      ({ actual, desired }) => {
        if (!actual || !desired) {
          return false;
        }
        return actual.toLowerCase().includes(desired.toLowerCase());
      }
    ),

    doesNotContain: new Comparator(
      {
        name: localized('does not contain'),
        arrayMatchFn: Array.prototype.every,
      },
      ({ actual, desired }) => {
        if (!desired) {
          return false;
        }
        if (!actual) {
          return true;
        }
        return !actual.toLowerCase().includes(desired.toLowerCase());
      }
    ),

    beginsWith: new Comparator(
      {
        name: localized('begins with'),
        arrayMatchFn: Array.prototype.some,
      },
      ({ actual, desired }) => {
        if (!actual || !desired) {
          return false;
        }
        return actual.toLowerCase().startsWith(desired.toLowerCase());
      }
    ),

    endsWith: new Comparator(
      {
        name: localized('ends with'),
        arrayMatchFn: Array.prototype.some,
      },
      ({ actual, desired }) => {
        if (!actual || !desired) {
          return false;
        }
        return actual.toLowerCase().endsWith(desired.toLowerCase());
      }
    ),

    equals: new Comparator(
      {
        name: localized('equals'),
        arrayMatchFn: Array.prototype.some,
      },
      ({ actual, desired }) => {
        if (!actual || !desired) {
          return actual === desired;
        }
        return actual.toLowerCase() === desired.toLowerCase();
      }
    ),

    matchesExpression: new Comparator(
      {
        name: localized('matches expression'),
        arrayMatchFn: Array.prototype.some,
        // The same RegExp the comparison builds, which throws on a broken pattern.
        checkValue: (value) => {
          try {
            new RegExp(value, 'gi');
            return null;
          } catch {
            return localized('Enter a valid regular expression.');
          }
        },
      },
      ({ actual, desired }) => {
        if (!actual || !desired) {
          return false;
        }
        return new RegExp(desired, 'gi').test(actual);
      }
    ),
  },
};

interface TemplateEnumValue {
  name: string;
  value: string;
}

export class Template {
  static Type = Types;
  static Comparator = Comparator;
  static Comparators = Comparators;

  key: string;
  name: string;
  type: string;
  values: Observable<TemplateEnumValue[]> | TemplateEnumValue[] | undefined;
  valueLabel: string | undefined;
  /** Shown in an empty value field, saying what to type. */
  placeholder?: string;
  /** A warning under a row whose value is missing, saying what it needs. */
  emptyHint?: string;
  valueForMessage?: (message: Message) => any;
  comparators: { [comparatorKey: string]: Comparator };

  constructor(key: string, type: string, options: Partial<Template> = {}) {
    this.key = key;
    this.type = type;

    const defaults = {
      name: this.key,
      values: undefined,
      valueLabel: undefined,
      comparators: Comparators[this.type] || {},
    };

    Object.assign(this, defaults, options);

    if (!this.key) {
      throw new Error('You must provide a valid key.');
    }
    if (!(this.type in Types)) {
      throw new Error('You must provide a valid type.');
    }
    if (this.type === Types.Enum && !this.values) {
      throw new Error('You must provide `values` when creating an enum.');
    }
  }

  createDefaultInstance() {
    return {
      templateKey: this.key,
      comparatorKey: Object.keys(this.comparators)[0],
      value: undefined,
    };
  }

  /** Whether an instance lacks the value this template takes, such as a condition's text. */
  isMissingValue(instance: { value?: any }) {
    return this.type !== Types.None && !instance.value;
  }

  /** Why an instance's value can't work, or null if it can: it's missing, or its comparator
   * can't use it, such as a broken pattern. */
  invalidReason(instance: {
    comparatorKey?: string;
    value?: any;
  }): { message: string; missing: boolean } | null {
    if (this.isMissingValue(instance)) return { message: this.emptyHint, missing: true };
    const message = this.comparators[instance.comparatorKey]?.checkValue?.(instance.value);
    return message ? { message, missing: false } : null;
  }

  coerceInstance(instance: { templateKey: string; comparatorKey: string; value: any }) {
    instance.templateKey = this.key;
    if (!this.comparators) {
      instance.comparatorKey = undefined;
    } else if (!Object.keys(this.comparators).includes(instance.comparatorKey)) {
      instance.comparatorKey = Object.keys(this.comparators)[0];
    }
    return instance;
  }

  evaluate(instance: { comparatorKey: string; value: any }, value: any) {
    let comparator = this.comparators[instance.comparatorKey];
    if (typeof comparator === 'undefined' || comparator === null) {
      comparator = Comparator.Default;
    }
    return comparator.evaluate({
      actual: value,
      desired: instance.value,
    });
  }
}

/** The `invalidReason` of an instance's own template among `templates`. */
export function invalidReasonFor(
  instance: { templateKey: string; comparatorKey?: string; value?: any },
  templates: Template[]
) {
  return templates.find((t) => t.key === instance.templateKey)?.invalidReason(instance);
}
