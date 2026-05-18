#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { homedir } from "node:os";
import { join } from "node:path";
import { KvClient } from "./client.js";

const email = process.env.KV_EMAIL;
const password = process.env.KV_PASSWORD;
if (!email || !password) {
  console.error("Set KV_EMAIL and KV_PASSWORD env vars.");
  process.exit(1);
}

const sessionPath =
  process.env.KV_SESSION_FILE ??
  join(homedir(), ".cache", "kuchnia-vikinga-mcp", "session.cookie");

const client = new KvClient(email, password, sessionPath);
await client.loadSession();

type Order = {
  orderId: number;
  dateFrom: string;
  dateTo: string;
  status: string;
  diet: {
    tierName: string;
    calories: number;
    dietOptionName: string;
    menuConfiguration: boolean;
  };
  deliveries: Array<{
    deliveryId: number;
    date: string;
    deleted: boolean;
    deliveryMeals: Array<{
      deliveryMealId: number;
      dietCaloriesMealId: number;
      amount: number;
      deleted: boolean;
      addedByUser: boolean;
    }>;
  }>;
};

type MenuMeal = {
  deliveryMealId: number;
  amount: number;
  mealName: string;
  mealPriority: number;
  menuMealId: number;
  menuMealName: string;
  thermo: string;
  dietCaloriesMealId: number;
  nutrition: {
    weight: number;
    calories: number;
    fat: number;
    protein: number;
    carbohydrate: number;
    dietaryFiber: number;
    sugar: number;
    salt: number;
    saturatedFattyAcids: number;
  };
  allergens?: string[];
  ingredients?: Array<{ name: string; major: boolean }>;
};

type SwitchOption = {
  menuMealDetails: Omit<MenuMeal, "deliveryMealId" | "mealName" | "mealPriority" | "amount">;
};

const slimNutrition = (n: MenuMeal["nutrition"]) => ({
  kcal: n.calories,
  protein_g: n.protein,
  fat_g: n.fat,
  carbs_g: n.carbohydrate,
  fiber_g: n.dietaryFiber,
  weight_g: n.weight,
});

const slimMeal = (m: MenuMeal, opts: { ingredients?: boolean; allergens?: boolean }) => ({
  deliveryMealId: m.deliveryMealId,
  slot: m.mealName,
  slotPriority: m.mealPriority,
  name: m.menuMealName,
  dietCaloriesMealId: m.dietCaloriesMealId,
  thermo: m.thermo,
  nutrition: slimNutrition(m.nutrition),
  ...(opts.allergens && m.allergens ? { allergens: m.allergens.filter((a) => a) } : {}),
  ...(opts.ingredients && m.ingredients
    ? { ingredients: m.ingredients.map((i) => i.name) }
    : {}),
});

const tools = [
  {
    name: "get_profile",
    description: "Profil zalogowanego klienta (imię, e-mail, adres, preferencje, dietExtraNeeds).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_client",
    description: "Dane klienta cateringu (adresy, zgody marketingowe).",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_active_orders",
    description: "Lista ID aktywnych zamówień.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_order",
    description:
      "Pełne info o zamówieniu: dieta, zakres dat, lista dostaw (deliveries) z deliveryMealId i obecnie wybranymi dietCaloriesMealId. Bez treści menu — to bierzemy z get_delivery_menu.",
    inputSchema: {
      type: "object",
      properties: { orderId: { type: "integer" } },
      required: ["orderId"],
    },
  },
  {
    name: "get_delivery_menu",
    description:
      "Co jest aktualnie wybrane na dany dzień dostawy (śniadanie/obiad/podwieczorek/kolacja) z makro. Domyślnie bez listy składników i alergenów — włącz flagami żeby je dostać.",
    inputSchema: {
      type: "object",
      properties: {
        deliveryId: { type: "integer" },
        includeIngredients: { type: "boolean", default: false },
        includeAllergens: { type: "boolean", default: false },
      },
      required: ["deliveryId"],
    },
  },
  {
    name: "get_meal_options",
    description:
      "Lista alternatyw dla konkretnego slotu w danym dniu (te same kalorie, ten sam typ posiłku). Każda opcja ma dietCaloriesMealId potrzebne do switch_meal.",
    inputSchema: {
      type: "object",
      properties: {
        orderId: { type: "integer" },
        deliveryId: { type: "integer" },
        deliveryMealId: { type: "integer" },
        includeIngredients: { type: "boolean", default: false },
        includeAllergens: { type: "boolean", default: false },
      },
      required: ["orderId", "deliveryId", "deliveryMealId"],
    },
  },
  {
    name: "switch_meal",
    description:
      "Wymień posiłek w slocie na inny wariant. dietCaloriesMealId musi być z listy z get_meal_options.",
    inputSchema: {
      type: "object",
      properties: {
        orderId: { type: "integer" },
        deliveryId: { type: "integer" },
        deliveryMealId: { type: "integer" },
        dietCaloriesMealId: { type: "integer" },
        amount: { type: "integer", default: 1 },
      },
      required: ["orderId", "deliveryId", "deliveryMealId", "dietCaloriesMealId"],
    },
  },
];

const server = new Server(
  { name: "kuchnia-vikinga-mcp", version: "0.1.0" },
  { capabilities: { tools: {} } },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

const json = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
});

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args = {} } = req.params;
  const a = args as Record<string, any>;

  switch (name) {
    case "get_profile":
      return json(await client.get("/api/profile"));

    case "get_client":
      return json(await client.get("/api/company/customer/client"));

    case "get_active_orders":
      return json(await client.get<number[]>("/api/company/customer/order/active-ids"));

    case "get_order": {
      const o = await client.get<Order>(`/api/company/customer/order/${a.orderId}`);
      return json({
        orderId: o.orderId,
        status: o.status,
        dateFrom: o.dateFrom,
        dateTo: o.dateTo,
        diet: o.diet,
        deliveries: o.deliveries
          .filter((d) => !d.deleted)
          .map((d) => ({
            deliveryId: d.deliveryId,
            date: d.date,
            meals: d.deliveryMeals
              .filter((m) => !m.deleted)
              .map((m) => ({
                deliveryMealId: m.deliveryMealId,
                dietCaloriesMealId: m.dietCaloriesMealId,
                amount: m.amount,
                addedByUser: m.addedByUser,
              })),
          })),
      });
    }

    case "get_delivery_menu": {
      const data = await client.get<{
        menuVisible: string;
        deliveryMenuMeal: MenuMeal[];
      }>(`/api/company/general/menus/delivery/${a.deliveryId}/new`);
      return json({
        menuVisible: data.menuVisible,
        meals: data.deliveryMenuMeal.map((m) =>
          slimMeal(m, {
            ingredients: !!a.includeIngredients,
            allergens: !!a.includeAllergens,
          }),
        ),
      });
    }

    case "get_meal_options": {
      const data = await client.get<{
        menuVisible: string;
        mealChangeOptions: SwitchOption[];
      }>(
        `/api/company/customer/order/${a.orderId}/deliveries/${a.deliveryId}/delivery-meals/${a.deliveryMealId}/switch`,
      );
      return json({
        menuVisible: data.menuVisible,
        options: data.mealChangeOptions.map((o) => ({
          name: o.menuMealDetails.menuMealName,
          dietCaloriesMealId: o.menuMealDetails.dietCaloriesMealId,
          thermo: o.menuMealDetails.thermo,
          nutrition: slimNutrition(o.menuMealDetails.nutrition),
          ...(a.includeAllergens && o.menuMealDetails.allergens
            ? { allergens: o.menuMealDetails.allergens.filter((x) => x) }
            : {}),
          ...(a.includeIngredients && o.menuMealDetails.ingredients
            ? { ingredients: o.menuMealDetails.ingredients.map((i) => i.name) }
            : {}),
        })),
      });
    }

    case "switch_meal": {
      const amount = a.amount ?? 1;
      const path =
        `/api/company/customer/order/${a.orderId}` +
        `/deliveries/${a.deliveryId}` +
        `/delivery-meals/${a.deliveryMealId}` +
        `/switch?amount=${amount}&dietCaloriesMealId=${a.dietCaloriesMealId}`;
      return json(await client.put(path));
    }
  }
  throw new Error(`Unknown tool: ${name}`);
});

await server.connect(new StdioServerTransport());
