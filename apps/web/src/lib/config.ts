/** Where the API lives. The one place this default is written. */
export const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3001/api/v1";

/** The API's origin, for avatars and authorised file links. */
export const API_ORIGIN = API_URL.replace(/\/api\/v1\/?$/, "");
