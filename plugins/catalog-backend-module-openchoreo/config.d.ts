export interface Config {
  openchoreo?: {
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
