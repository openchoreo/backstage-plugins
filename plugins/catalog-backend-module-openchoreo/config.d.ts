export interface Config {
  openriti?: {
    /**
     * Base URL for the OpenRiti API
     */
    baseUrl: string;
    /**
     * Optional authentication token for OpenRiti API
     */
    token?: string;
  };
}
