import { APP_INITIALIZER, ApplicationConfig, provideZoneChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { routes } from './app.routes';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { MqttService } from './mqtt/mqtt.service';

function initializeMqttService(mqttService: MqttService) {
  return () => mqttService.initialise(); // Should return void | Promise<void>
}

export const appConfig: ApplicationConfig = {
  providers: [
    // 0096-CHG: Angular 21+ is zoneless by default. The Editor relies on zone.js to refresh views after MQTT and
    // other asynchronous callbacks, so keep zone-based change detection (the behaviour of Angular 20 and earlier).
    // The upgrade migration that normally adds this failed (bootstrap-options-migration: "Path main.ts does not exist").
    provideZoneChangeDetection(),
    provideHttpClient(withXhr()),
    provideRouter(routes),
    MqttService,
    {
      provide: APP_INITIALIZER,
      useFactory: initializeMqttService,
      deps: [MqttService],
      multi: true,
    },
    provideAnimationsAsync(),
  ],
};
