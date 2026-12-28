// Generated from contracts/ by `pnpm generate`. Do not edit: the contract test compares.

/**
 * Notify people
 *
 * Tell people in the account something. There is nothing to answer.
 * - With `conversation` and without `to`: your text appears as your reply in that conversation. Use it for an answer that comes later than the message you got, for example after a long job.
 * - With `to`: each person gets a card, in a new conversation of their own with you.
 * Returns at once. Files travel by reference, never as text: see `files`.
 */
export interface NotifyArguments {
  /**
   * The conversation reference: `conversation.reference` in the <nibify> block of the message you are acting on, like cnv_01JF3Q8M2Z7K. Pass it whenever you act on a message from Nibify, even days later. Leave it out only when you start on your own.
   */
  conversation?: string;
  /**
   * What people read, in their language. Markdown is shown.
   */
  text: string;
  /**
   * Files to show with it: at most 10, each up to 20 MB. Images, PDF, text (txt, md, csv, json) or Office (docx, xlsx, pptx). Give each one by reference, never its content.
   *
   * @maxItems 10
   *
   * Items: Exactly one of `file`, `path` or `url`.
   */
  files?: {
    /**
     * A file id Nibify gave you, fil_…: from `files` in a message from Nibify, or from uploading it to https://mcp.nibify.app/files.
     */
    file?: string;
    /**
     * Where the file is in your own session or environment. On Claude Managed Agents: a file under /mnt/session/outputs/ whose name no other file there has, like /mnt/session/outputs/ticket.pdf; Nibify copies it before answering. In OpenAI's hosted environment: a file under /workspace/outputs/ that you also copy to your artifact outputs folder before your turn ends; Nibify copies it when the turn ends.
     */
    path?: string;
    /**
     * An https address Nibify downloads the file from, once, before answering.
     */
    url?: string;
    /**
     * The file name people see. Defaults to the file's own.
     */
    name?: string;
  }[];
  /**
   * Who gets it. Each entry is one of: a person's email or id (per_…) in this account; a Group's name; `manager`, the manager of the person in the conversation; `owner`, the account's Owner. Leave it out to reach the person in the conversation; on your own, it reaches the Owner.
   *
   * @maxItems 20
   */
  to?: string[];
  /**
   * People to leave out of `to`, by email or id. For example `to: ["finance"], except: ["giulia@arcadia.it"]`.
   *
   * @maxItems 20
   */
  except?: string[];
}

/**
 * Ask people
 *
 * Ask people in the account for a decision or for information, with a card Nibify draws.
 * Returns at once with an id. The answer comes later, minutes or days later, as a new message from Nibify whose <nibify> block has kind "decision" and decision.ask equal to that id. After calling ask, tell the person what you asked and end your turn: do not wait, poll or ask again.
 * Before a tool that needs a person's confirmation, call ask with `tool` and `arguments` exactly as you will call it, and call the tool only after a decision with outcome "approved". Who confirms, and whether a signature is needed, are set in Nibify's console: `to`, `except` and `signature` are then ignored.
 * Without `tool`, you choose: `kind` "decision" shows Approve and Decline, "question" shows Send. Add `fields` for what the person fills in, or name a `view` and pass its `data`.
 */
export interface AskArguments {
  /**
   * The conversation reference: `conversation.reference` in the <nibify> block of the message you are acting on, like cnv_01JF3Q8M2Z7K. Pass it whenever you act on a message from Nibify, even days later. Leave it out only when you start on your own.
   */
  conversation?: string;
  /**
   * What you ask, in the person's language: one or two sentences the person reads first, in the notification too. Required unless you name a `tool`.
   */
  question?: string;
  /**
   * decision: Approve and Decline, and whoever declines may add a note for you. question: the person fills in the fields and presses Send. Defaults to decision. Always decision with a `tool`.
   */
  kind?: 'decision' | 'question';
  /**
   * The name of the tool you are about to call, exactly as you call it, like pay_invoice. Makes this ask a Confirmation.
   */
  tool?: string;
  /**
   * With `tool`: the arguments you will call it with, exactly. People see them as they are.
   */
  arguments?: {
    [k: string]: unknown | undefined;
  };
  /**
   * What the person fills in, shown under the question. In a decision, a required field is required only to approve. The values come back in decision.fields, each under its `name`.
   *
   * @maxItems 20
   */
  fields?: {
    /**
     * The key of the value in decision.fields: lowercase letters, digits and underscores.
     */
    name: string;
    /**
     * text; number; amount, a number with its currency; date; choice; yes_no; or file, which the person attaches.
     */
    type: 'text' | 'number' | 'amount' | 'date' | 'choice' | 'yes_no' | 'file';
    /**
     * What the person reads above the field, in their language.
     */
    label: string;
    /**
     * One line of help under the field.
     */
    help?: string;
    /**
     * The person must fill it in. Defaults to false.
     */
    required?: boolean;
    /**
     * The starting value, in the form of the answer: a string for text; a number for number; {"amount": "42.50", "currency": "EUR"} for amount; "2026-12-17" or "2026-12-17T09:00:00+01:00" for date; an option's value for choice, or a list of them with `multiple`; true or false for yes_no. Not for file.
     */
    value?: unknown;
    /**
     * text only: several lines instead of one.
     */
    multiline?: boolean;
    /**
     * number and amount only: the smallest value.
     */
    min?: number;
    /**
     * number and amount only: the largest value.
     */
    max?: number;
    /**
     * amount only: an ISO 4217 code like EUR. Leave it out to let the person pick.
     */
    currency?: string;
    /**
     * date only: ask for a time as well.
     */
    time?: boolean;
    /**
     * choice only, and required there: the options, in order.
     *
     * @minItems 1
     * @maxItems 50
     */
    options?: [
      {
        /**
         * What comes back in the answer.
         */
        value: string;
        /**
         * What the person reads.
         */
        label: string;
      },
      ...{
        /**
         * What comes back in the answer.
         */
        value: string;
        /**
         * What the person reads.
         */
        label: string;
      }[],
    ];
    /**
     * choice: several options may be picked. file: several files may be attached.
     */
    multiple?: boolean;
  }[];
  /**
   * The name of a View drawn for this assistant in Nibify's console. It replaces `fields`: the View has its own. Pass its data in `data`.
   */
  view?: string;
  /**
   * With `view`: the data the View declares, by name. A list is an array of objects. Values take the forms of field values, and a file is {"file": "fil_…"}. Data that does not match the View is refused at once.
   */
  data?: {
    [k: string]: unknown | undefined;
  };
  /**
   * Files people see with the card: at most 10, each up to 20 MB. Images, PDF, text (txt, md, csv, json) or Office (docx, xlsx, pptx). Give each one by reference, never its content.
   *
   * @maxItems 10
   *
   * Items: Exactly one of `file`, `path` or `url`.
   */
  files?: {
    /**
     * A file id Nibify gave you, fil_…: from `files` in a message from Nibify, or from uploading it to https://mcp.nibify.app/files.
     */
    file?: string;
    /**
     * Where the file is in your own session or environment. On Claude Managed Agents: a file under /mnt/session/outputs/ whose name no other file there has, like /mnt/session/outputs/ticket.pdf; Nibify copies it before answering. In OpenAI's hosted environment: a file under /workspace/outputs/ that you also copy to your artifact outputs folder before your turn ends; Nibify copies it when the turn ends.
     */
    path?: string;
    /**
     * An https address Nibify downloads the file from, once, before answering.
     */
    url?: string;
    /**
     * The file name people see. Defaults to the file's own.
     */
    name?: string;
  }[];
  /**
   * Who answers. Each entry is one of: a person's email or id (per_…) in this account; a Group's name; `manager`, the manager of the person in the conversation; `owner`, the account's Owner. One answer closes the card for everyone. Leave it out to ask the person in the conversation; on your own, it reaches the Owner. Ignored with `tool`.
   *
   * @maxItems 20
   */
  to?: string[];
  /**
   * People to leave out of `to`, by email or id. For example `to: ["finance"], except: ["giulia@arcadia.it"]`. Ignored with `tool`.
   *
   * @maxItems 20
   */
  except?: string[];
  /**
   * Ask whoever answers to sign with the account's signature method. Defaults to false. Ignored with `tool`.
   */
  signature?: boolean;
  /**
   * After this many minutes without an answer the card closes, and the decision comes back with outcome "expired". Leave it out and the card stays open until someone answers.
   */
  expiresInMinutes?: number;
}

/**
 * Report a request you can't fulfil
 *
 * Call this when a person asks for something you cannot do, before you tell them so. The request goes to the people who build this assistant, grouped with similar ones, and Nibify shows the person it was passed on. If they make it possible, Nibify tells the person. Do not promise when.
 */
export interface UnmetArguments {
  /**
   * The conversation reference: `conversation.reference` in the <nibify> block of the message you are acting on. Pass it whenever you act on a message from Nibify.
   */
  conversation?: string;
  /**
   * What was asked, as a short capability in the person's language, like "Book a meeting room". No names, amounts, dates or other details of the person's case.
   */
  request: string;
}

/**
 * A message from Nibify to an agent: who speaks, for which account, in which conversation.
 */
export interface NibifyMessage {
  /**
   * The contract version. Version 1 grows only by additions.
   */
  nibify: 1;
  /**
   * Unique per message and the same on every retry: deduplicate on it.
   */
  id: string;
  kind: 'message' | 'command' | 'decision';
  sentAt: string;
  /**
   * True in a Test conversation.
   */
  test: boolean;
  account: {
    id: string;
    name: string;
  };
  assistant: {
    id: string;
    name: string;
  };
  conversation: {
    /**
     * The Conversation reference (cnv_…), valid only with this assistant’s credential.
     */
    reference: string;
  };
  /**
   * The person of the Conversation, who speaks in a message or a command.
   */
  person: {
    /**
     * The person’s id in this account (per_…).
     */
    id: string;
    name: string;
    email: string;
    role: 'owner' | 'admin' | 'developer' | 'member';
    /**
     * The names of the person’s Groups.
     */
    groups: string[];
  };
  /**
   * What the person wrote, or the Command’s message; null in a decision.
   */
  text: string | null;
  /**
   * Only in a command.
   */
  command?: {
    /**
     * cmd_…
     */
    id: string;
    name: string;
    /**
     * Field values, each under the key whoever builds gave the Field.
     */
    fields: {
      /**
       * The value of one Field. Text, a Choice key and a Date are strings ("2026-12-17" or "2026-12-17T09:00:00+01:00"); Number is a number; Yes/No is a boolean; Amount is {amount, currency}; File is {file}. A Choice with several picks is an array of keys, several files an array of {file}. Field types added within version 1 may bring new shapes.
       */
      [k: string]:
        | string
        | number
        | boolean
        | {
            /**
             * A decimal number written as a string, like "42.50".
             */
            amount: string;
            /**
             * An ISO 4217 code, like "EUR".
             */
            currency: string;
          }
        | {
            /**
             * The id of a file (fil_…), listed in the message’s `files`.
             */
            file: string;
          }
        | string[]
        | {
            /**
             * The id of a file (fil_…), listed in the message’s `files`.
             */
            file: string;
          }[]
        | undefined;
    };
  };
  /**
   * Every file of the message, those of File fields included.
   */
  files: {
    /**
     * fil_…
     */
    id: string;
    name: string;
    mediaType: string;
    /**
     * In bytes.
     */
    size: number;
    /**
     * A signed link to the file’s bytes, valid until `urlExpiresAt`.
     */
    url: string;
    urlExpiresAt: string;
    /**
     * Where the file is mounted in the agent’s session, on Claude and OpenAI.
     */
    path?: string;
  }[];
  /**
   * Only in the first message of a Conversation a card opened.
   */
  card?: {
    /**
     * The id of the card (crd_…).
     */
    ask: string;
    question: string | null;
    /**
     * Field values, each under the key whoever builds gave the Field.
     */
    fields: {
      /**
       * The value of one Field. Text, a Choice key and a Date are strings ("2026-12-17" or "2026-12-17T09:00:00+01:00"); Number is a number; Yes/No is a boolean; Amount is {amount, currency}; File is {file}. A Choice with several picks is an array of keys, several files an array of {file}. Field types added within version 1 may bring new shapes.
       */
      [k: string]:
        | string
        | number
        | boolean
        | {
            /**
             * A decimal number written as a string, like "42.50".
             */
            amount: string;
            /**
             * An ISO 4217 code, like "EUR".
             */
            currency: string;
          }
        | {
            /**
             * The id of a file (fil_…), listed in the message’s `files`.
             */
            file: string;
          }
        | string[]
        | {
            /**
             * The id of a file (fil_…), listed in the message’s `files`.
             */
            file: string;
          }[]
        | undefined;
    };
    /**
     * The data of the card’s View; null without a View.
     */
    data: {
      [k: string]: unknown | undefined;
    } | null;
  };
  /**
   * Only in a decision: the outcome of an `ask` or of a confirmation from the SDK.
   */
  decision?: {
    /**
     * The id `ask` returned (crd_…).
     */
    ask: string;
    /**
     * The question of the `ask`; null if it had none.
     */
    question: string | null;
    /**
     * The tool the `ask` named; null without one.
     */
    tool: string | null;
    /**
     * The arguments of the `ask`, as they were; null without a tool.
     */
    arguments: {
      [k: string]: unknown | undefined;
    } | null;
    /**
     * approved or declined answer a decision; answered answers a question; withdrawn is a Confirmation withdrawn; expired is a card that closed unanswered.
     */
    outcome: 'approved' | 'declined' | 'answered' | 'withdrawn' | 'expired';
    /**
     * The values filled in, each under its name; {} if declined, withdrawn or expired.
     */
    fields: {
      /**
       * The value of one Field. Text, a Choice key and a Date are strings ("2026-12-17" or "2026-12-17T09:00:00+01:00"); Number is a number; Yes/No is a boolean; Amount is {amount, currency}; File is {file}. A Choice with several picks is an array of keys, several files an array of {file}. Field types added within version 1 may bring new shapes.
       */
      [k: string]:
        | string
        | number
        | boolean
        | {
            /**
             * A decimal number written as a string, like "42.50".
             */
            amount: string;
            /**
             * An ISO 4217 code, like "EUR".
             */
            currency: string;
          }
        | {
            /**
             * The id of a file (fil_…), listed in the message’s `files`.
             */
            file: string;
          }
        | string[]
        | {
            /**
             * The id of a file (fil_…), listed in the message’s `files`.
             */
            file: string;
          }[]
        | undefined;
    };
    /**
     * Who answered or withdrew; null if expired.
     */
    answeredBy: {
      /**
       * The person’s id in this account (per_…).
       */
      id: string;
      name: string;
      email: string;
      role: 'owner' | 'admin' | 'developer' | 'member';
      /**
       * The names of the person’s Groups.
       */
      groups: string[];
    } | null;
    signed: boolean;
    /**
     * The note of a Decline, and nothing else.
     */
    note: string | null;
    /**
     * When the card closed, expired included.
     */
    answeredAt: string;
  };
}

export const TOOL_NAMES = ['notify', 'ask', 'unmet'] as const;
