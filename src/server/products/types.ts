/** Everything the engine needs to know about one product. */
export type ProductProfile = {
  id: string;
  name: string;
  /** Hosts that belong to the product. Sessions are only ever sent to these. */
  hosts: RegExp;
  appUrl: string;
  loginUrl: string;
  openApiUrl: string | null;
  apiKey: {
    header: string;
    /** The only host the key is sent to. */
    host: string;
    pattern: RegExp;
    checkUrl: string;
    helpUrl: string;
    label: string;
  } | null;
  ignoredHosts: RegExp;
  helpCenterApi: string | null;
};
