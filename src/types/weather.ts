export interface WeatherData {
    latitude?: number;
    longitude?: number;
    rainfallBasis?: 'calendar' | 'rolling' | 'daily';
    dailyReadingDate?: string | null;
    rainWarning?: string;
    /** Free-tier field matched this location and the daily RPC refused it (PT402 / HTTP 402, or the older P0402). */
    rainfallProLocked?: boolean;
    wind: number;
    temp: number;
    humidity: number;
    windDirection: string;
    isError?: boolean;
    precip24h?: number | null;
    precip72h?: number | null;
    precipProb?: number;
}

export interface ForecastDay {
    date: string;
    tempHighF: number | null;
    tempLowF: number | null;
    rainChance: number | null;
    precipIn: number | null;
    conditions?: string;    // 'Partly Cloudy', etc.
    icon?: string;          // 'partly-cloudy-day', etc.
    cloudCover?: number;    // 0-100
    windSpeed?: number;     // mph
}

export interface ExtendedWeatherData {
    rainfallBasis?: 'calendar' | 'rolling' | 'daily';
    dailyReadingDate?: string | null;
    rainWarning?: string;
    /** Free-tier field matched this location and the daily RPC refused it (PT402 / HTTP 402, or the older P0402). */
    rainfallProLocked?: boolean;
    temp: number;
    feelsLike: number;
    humidity: number;
    wind: number;
    gusts: number;
    windDirection: string;
    dewPoint: number;
    precipProb: number;
    precip24h: number | null;
    precip72h: number | null;
    precip168h: number | null;
    isRainingNow: boolean;
    locationName: string;
    cloudCover: number;       // 0-100
    conditions: string;       // e.g., 'Partly Cloudy'
    icon: string;             // e.g., 'partly-cloudy-day'
    sunrise: string;          // HH:mm
    sunset: string;           // HH:mm
    isError?: boolean;
    forecastDays: ForecastDay[];
    latitude?: number;
    longitude?: number;
}
