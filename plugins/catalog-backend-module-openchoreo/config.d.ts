export interface Config {
  openriti?: {
    /**
     * Base URL for the OpenChoreo API
     */
    baseUrl: string;
    /**
     * Optional authentication token for OpenChoreo API
     */
    token?: string;
  };
}
