import "react-native-gesture-handler";
import "./global.css";
import { registerRootComponent } from "expo";

import App from "./App";
import { initSentry } from "./src/telemetry/sentry";

initSentry();
registerRootComponent(App);
