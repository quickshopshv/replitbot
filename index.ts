import { Bot, Context, InlineKeyboard } from 'grammy';
import * as dotenv from 'dotenv';
import Fuse from 'fuse.js';
import fetch from 'node-fetch';
import * as cheerio from 'cheerio';

dotenv.config();

const BOT_TOKEN = process.env.BOT_TOKEN;

if (!BOT_TOKEN) {
  console.error('BOT_TOKEN is required! Please add it to your .env file.');
  process.exit(1);
}

// Data Interfaces
interface Item {
  id: string;
  name: string;
  category: string;
  supplier: string;
  team: 'BAR' | 'KITCHEN';
}

interface CartItem {
  item: Item;
  quantity: number;
  disabled: boolean;
}

interface UserSession {
  userId: number;
  team?: 'BAR' | 'KITCHEN';
  cart: CartItem[];
  currentCategory?: string;
  lastMessageId?: number;
  isAdmin?: boolean;
}

interface Order {
  id: string;
  userId: number;
  date: string;
  team: 'BAR' | 'KITCHEN';
  items: CartItem[];
  status: 'pending' | 'sent' | 'completed';
}

// Global Data Storage
let barItems: Item[] = [];
let kitchenItems: Item[] = [];
let userSessions = new Map<number, UserSession>();
let orders: Order[] = [];

// Fuzzy Search Setup
const fuseOptions = {
  keys: ['name', 'category', 'supplier'],
  threshold: 0.4,
  includeScore: true
};

let barFuse: Fuse<Item>;
let kitchenFuse: Fuse<Item>;

// Helper Functions
function getUserSession(userId: number): UserSession {
  if (!userSessions.has(userId)) {
    userSessions.set(userId, {
      userId,
      cart: [],
      isAdmin: false
    });
  }
  return userSessions.get(userId)!;
}

// Check if user is admin (group admin)
async function isUserAdmin(ctx: any): Promise<boolean> {
  try {
    if (ctx.chat?.type === 'private') {
      // In private chats, check against a hardcoded admin list or return false
      return false;
    }
    
    const member = await ctx.api.getChatMember(ctx.chat.id, ctx.from.id);
    return member.status === 'administrator' || member.status === 'creator';
  } catch (error) {
    console.log('Error checking admin status:', error);
    return false;
  }
}

// Format date for order display
function formatDate(date: Date = new Date()): string {
  return date.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
}

// Group items by supplier
function groupItemsBySupplier(items: CartItem[]): { [supplier: string]: CartItem[] } {
  return items.reduce((groups, item) => {
    const supplier = item.item.supplier;
    if (!groups[supplier]) {
      groups[supplier] = [];
    }
    groups[supplier].push(item);
    return groups;
  }, {} as { [supplier: string]: CartItem[] });
}

function getItemsByTeam(team: 'BAR' | 'KITCHEN'): Item[] {
  return team === 'BAR' ? barItems : kitchenItems;
}

function getCategoriesForTeam(team: 'BAR' | 'KITCHEN'): string[] {
  const items = getItemsByTeam(team);
  const categories = [...new Set(items.map(item => item.category))];
  return categories.sort();
}

function getItemsByCategory(team: 'BAR' | 'KITCHEN', category: string): Item[] {
  const items = getItemsByTeam(team);
  return items.filter(item => item.category === category);
}

// CSV Parsing with proper comma handling
async function fetchSheetData(): Promise<void> {
  try {
    console.log('Fetching data from CSV exports with proper comma handling...');
    
    // Use CSV export URLs instead of HTML (avoids dynamic loading issues)
    const barUrl = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vR6pvoC1_qFJe4TkOwcyIiQImVT2g018lOCS-CRuoMceGsg9WJaF6n7eaSlTgTQh4058fTWrEJcV_rD/pub?output=csv&gid=0'; // BAR
    const kitchenUrl = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vR6pvoC1_qFJe4TkOwcyIiQImVT2g018lOCS-CRuoMceGsg9WJaF6n7eaSlTgTQh4058fTWrEJcV_rD/pub?output=csv&gid=710943364'; // KITCHEN
    
    // Fetch BAR data
    console.log('Fetching BAR data from CSV...');
    try {
      const barResponse = await fetch(barUrl);
      if (barResponse.ok) {
        const barCsv = await barResponse.text();
        barItems = parseCsvWithCommas(barCsv, 'BAR');
        console.log(`Loaded ${barItems.length} bar items`);
      } else {
        console.log('Could not fetch BAR data, using empty array');
        barItems = [];
      }
    } catch (error) {
      console.log('Error fetching BAR data:', error);
      barItems = [];
    }
    
    // Fetch KITCHEN data
    console.log('Fetching KITCHEN data from CSV...');
    try {
      const kitchenResponse = await fetch(kitchenUrl);
      if (kitchenResponse.ok) {
        const kitchenCsv = await kitchenResponse.text();
        kitchenItems = parseCsvWithCommas(kitchenCsv, 'KITCHEN');
        console.log(`Loaded ${kitchenItems.length} kitchen items`);
      } else {
        console.log('Could not fetch KITCHEN data, using empty array');
        kitchenItems = [];
      }
    } catch (error) {
      console.log('Error fetching KITCHEN data:', error);
      kitchenItems = [];
    }
    
    // Initialize fuzzy search
    kitchenFuse = new Fuse(kitchenItems, fuseOptions);
    barFuse = new Fuse(barItems, fuseOptions);
    
    console.log(`Total items loaded: Kitchen (${kitchenItems.length}), Bar (${barItems.length})`);
    
  } catch (error) {
    console.error('Error fetching sheet data:', error);
  }
}

// Disabled Google Sheets API parsing function - keeping for future use
/*
function parseApiSheetData(rows: any[][], team: 'BAR' | 'KITCHEN'): Item[] {
  const items: Item[] = [];
  
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    
    // Skip header row or empty rows
    if (!row || row.length < 3) continue;
    if (i === 0 && (row[0]?.toLowerCase().includes('supplier') || row[1]?.toLowerCase().includes('category'))) continue;
    
    const supplier = row[0]?.toString().trim();
    const category = row[1]?.toString().trim();
    const itemName = row[2]?.toString().trim();
    
    if (supplier && category && itemName) {
      items.push({
        id: `${team.toLowerCase()}_${i}`,
        name: itemName,
        category: category,
        supplier: supplier,
        team: team
      });
    }
  }
  
  return items;
}
*/

// CSV Parser that properly handles commas in quoted fields
function parseCsvWithCommas(csvData: string, team: 'BAR' | 'KITCHEN'): Item[] {
  const items: Item[] = [];
  const lines = csvData.split(/\r?\n/);
  
  console.log(`Parsing CSV for ${team} team, found ${lines.length} lines`);
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    
    // Skip header row
    if (i === 0 && (line.toLowerCase().includes('supplier') || line.toLowerCase().includes('category'))) {
      console.log(`Skipping header: ${line}`);
      continue;
    }
    
    // Parse CSV line properly handling quoted fields with commas
    const fields = parseCsvLine(line);
    
    if (fields.length >= 3) {
      const supplier = fields[0].trim();
      const category = fields[1].trim();
      const itemName = fields[2].trim();
      
      // Log first few items for debugging
      if (items.length < 3) {
        console.log(`Item ${items.length}: supplier="${supplier}", category="${category}", item="${itemName}"`);
      }
      
      if (supplier && category && itemName) {
        items.push({
          id: `${team.toLowerCase()}_${i}`,
          name: itemName,
          category: category,
          supplier: supplier,
          team: team
        });
      }
    }
  }
  
  console.log(`Parsed ${items.length} items for ${team} team`);
  return items;
}

// Helper function to parse a CSV line with quoted fields
function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === ',' && !inQuotes) {
      fields.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  
  // Add the last field
  fields.push(current);
  
  return fields;
}

// Create Bot Instance
const bot = new Bot(BOT_TOKEN);

// Welcome & Team Selection
bot.command('start', async (ctx) => {
  const session = getUserSession(ctx.from!.id);
  
  // Check if user is admin
  session.isAdmin = await isUserAdmin(ctx);
  
  const welcomeKeyboard = new InlineKeyboard()
    .text('🍴 KITCHEN Team', 'select_team:KITCHEN')
    .text('🍹 BAR Team', 'select_team:BAR');
  
  // Add admin options if user is admin
  if (session.isAdmin) {
    welcomeKeyboard.row().text('📋 View All Orders (Admin)', 'admin_orders');
  }
  
  await ctx.reply(
    '🏪 **Welcome to KALI Easy Order!**\n\n' +
    'Choose your team to get started with ordering supplies in your language.\n\n' +
    '🍴 **KITCHEN** - Food ingredients, cooking supplies, utensils\n' +
    '🍹 **BAR** - Beverages, bar tools, glassware\n\n' +
    'Select your team:',
    {
      reply_markup: welcomeKeyboard,
      parse_mode: 'Markdown'
    }
  );
});

// Team Selection Handler
bot.callbackQuery(/select_team:(.+)/, async (ctx) => {
  const team = ctx.match[1] as 'BAR' | 'KITCHEN';
  const session = getUserSession(ctx.from!.id);
  session.team = team;
  
  // Auto-invite to team channel
  const channelUrl = team === 'KITCHEN' 
    ? 'https://t.me/c/3049165819/5' 
    : 'https://t.me/c/3049165819/14';
  
  const teamEmoji = team === 'KITCHEN' ? '🍴' : '🍹';
  
  await ctx.editMessageText(
    `${teamEmoji} **Welcome to ${team} Team!**\n\n` +
    `Join your team channel: [${team} Channel](${channelUrl})\n\n` +
    'Use the menu below to browse categories and manage your orders:',
    {
      parse_mode: 'Markdown',
      reply_markup: getMainMenuKeyboard()
    }
  );
  
  // Set up reply keyboard for navigation
  await ctx.reply(
    'Navigation Menu:',
    {
      reply_markup: {
        keyboard: [
          [{ text: '📂 Categories' }, { text: '🔍 Search' }],
          [{ text: '🛒 Cart' }, { text: '🔄 Refresh' }]
        ],
        resize_keyboard: true
      }
    }
  );
  
  await showCategories(ctx, team);
});

// Main Menu Keyboard
function getMainMenuKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('📂 Browse Categories', 'show_categories')
    .text('🔍 Search Items', 'search_items').row()
    .text('🛒 View Cart', 'show_cart')
    .text('🔄 Refresh Data', 'refresh_data');
}

// Category Display
async function showCategories(ctx: any, team: 'BAR' | 'KITCHEN') {
  const categories = getCategoriesForTeam(team);
  const keyboard = new InlineKeyboard();
  
  // Add view cart button at the top
  keyboard.text('🛒 View Cart', 'show_cart').row();
  
  // Display categories in 2 columns, remove folder icon
  categories.forEach((category, index) => {
    // Use simple index-based callback data to avoid Unicode issues
    const categoryId = `${team.toLowerCase()}_cat_${index}`;
    keyboard.text(`${category}`, `category:${categoryId}`);
    if ((index + 1) % 2 === 0) keyboard.row(); // 2 columns
  });
  
  // Handle odd number of categories
  if (categories.length % 2 !== 0) keyboard.row();
  
  keyboard.text('🔙 Back to Menu', 'main_menu');
  
  const teamEmoji = team === 'KITCHEN' ? '🍴' : '🍹';
  const message = `${teamEmoji} **${team} Categories**\n\nSelect a category to view items:`;
  
  if (ctx.callbackQuery) {
    await ctx.editMessageText(message, {
      reply_markup: keyboard,
      parse_mode: 'Markdown'
    });
  } else {
    await ctx.reply(message, {
      reply_markup: keyboard,
      parse_mode: 'Markdown'
    });
  }
}

// Category Items Display
bot.callbackQuery(/category:(.+)/, async (ctx) => {
  const categoryId = ctx.match[1];
  const session = getUserSession(ctx.from!.id);
  
  if (!session.team) {
    await ctx.answerCallbackQuery('Please select a team first using /start');
    return;
  }
  
  // Parse category ID to get actual category name
  let category: string;
  if (categoryId.startsWith('bar_cat_') || categoryId.startsWith('kitchen_cat_')) {
    const parts = categoryId.split('_');
    const teamName = parts[0].toUpperCase() as 'BAR' | 'KITCHEN';
    const index = parseInt(parts[2]);
    const categories = getCategoriesForTeam(teamName);
    category = categories[index];
  } else {
    // Fallback for direct category names (old format)
    category = categoryId;
  }
  
  session.currentCategory = category;
  const items = getItemsByCategory(session.team, category);
  
  if (items.length === 0) {
    await ctx.editMessageText(
      `📁 **${category}**\n\nNo items found in this category.`,
      {
        reply_markup: new InlineKeyboard().text('🔙 Back to Categories', 'show_categories'),
        parse_mode: 'Markdown'
      }
    );
    return;
  }
  
  // Clean display: show items without bullets/numbers
  let message = `**${category}**\n\n`;
  const keyboard = new InlineKeyboard();
  const session = getUserSession(ctx.from!.id);
  
  items.forEach((item, index) => {
    // Check if item is in cart to show checkmark
    const isInCart = session.cart.some(cartItem => cartItem.id === item.id);
    const statusIcon = isInCart ? '☑️' : '';
    message += `${statusIcon} ${item.name}\n`;
    
    // Remove numbers from button text
    const buttonText = `${item.name.substring(0, 30)}${item.name.length > 30 ? '...' : ''}`;
    keyboard.text(buttonText, `add_to_cart:${item.id}`);
    if ((index + 1) % 2 === 0) keyboard.row(); // 2 items per row
  });
  
  if (items.length % 2 !== 0) keyboard.row(); // Handle odd number of items
  keyboard.text('🔙 Back to Categories', 'show_categories');
  
  await ctx.editMessageText(message, {
    reply_markup: keyboard,
    parse_mode: 'Markdown'
  });
});

// Add to Cart Handler (replaces individual item display)
bot.callbackQuery(/add_to_cart:(.+)/, async (ctx) => {
  const itemId = ctx.match[1];
  const session = getUserSession(ctx.from!.id);
  
  const allItems = [...barItems, ...kitchenItems];
  const item = allItems.find(i => i.id === itemId);
  
  if (!item) {
    await ctx.answerCallbackQuery('Item not found');
    return;
  }
  
  // Check if item already in cart
  const existingIndex = session.cart.findIndex(cartItem => cartItem.item.id === item.id);
  
  if (existingIndex >= 0) {
    // Item already in cart, remove it
    session.cart.splice(existingIndex, 1);
    await ctx.answerCallbackQuery(`❌ Removed ${item.name} from cart`);
  } else {
    // Add item to cart
    session.cart.push({
      item: item,
      quantity: 1,
      disabled: false
    });
    await ctx.answerCallbackQuery(`✅ Added ${item.name} to cart`);
  }
  
  // Refresh the category view to show updated status
  await refreshCategoryView(ctx, session);
});

// Helper function to refresh category view
async function refreshCategoryView(ctx: any, session?: any) {
  if (!session) session = getUserSession(ctx.from!.id);
  
  if (!session.team || !session.currentCategory) {
    await ctx.answerCallbackQuery('Please select a team and category first');
    return;
  }
  
  const categories = getCategoriesForTeam(session.team);
  const categoryIndex = categories.findIndex(cat => cat === session.currentCategory);
  
  if (categoryIndex >= 0) {
    const categoryId = `${session.team.toLowerCase()}_cat_${categoryIndex}`;
    const items = getItemsByCategory(session.team, session.currentCategory);
    
    // Clean display: show items without bullets/numbers
    let message = `**${session.currentCategory}**\n\n`;
    const keyboard = new InlineKeyboard();
    
    items.forEach((item, index) => {
      // Check if item is in cart to show checkmark
      const isInCart = session.cart.some(cartItem => cartItem.item.id === item.id);
      const statusIcon = isInCart ? '☑️' : '';
      message += `${statusIcon} ${item.name}\n`;
      
      // Remove numbers from button text
      const buttonText = `${item.name.substring(0, 30)}${item.name.length > 30 ? '...' : ''}`;
      keyboard.text(buttonText, `add_to_cart:${item.id}`);
      if ((index + 1) % 2 === 0) keyboard.row(); // 2 items per row
    });
    
    if (items.length % 2 !== 0) keyboard.row(); // Handle odd number of items
    keyboard.text('🔙 Back to Categories', 'show_categories');
    
    await ctx.editMessageText(message, {
      reply_markup: keyboard,
      parse_mode: 'Markdown'
    });
  }
}

// Show Cart
bot.callbackQuery('show_cart', async (ctx) => {
  await showCart(ctx);
});

async function showCart(ctx: any) {
  const session = getUserSession(ctx.from!.id);
  
  if (session.cart.length === 0) {
    await ctx.editMessageText(
      '🛒 **Your Cart is Empty**\n\nAdd items from categories to start building your order.',
      {
        reply_markup: new InlineKeyboard().text('📂 Browse Categories', 'show_categories'),
        parse_mode: 'Markdown'
      }
    );
    return;
  }
  
  let message = '🛒 **Your Cart**\n\n';
  const keyboard = new InlineKeyboard();
  
  session.cart.forEach((cartItem, index) => {
    const status = cartItem.disabled ? '❌' : '✅';
    message += `${status} ${cartItem.item.name} (${cartItem.quantity})\n`;
    
    if (!cartItem.disabled) {
      keyboard.text(`➕ ${index + 1}`, `cart_add:${index}`)
               .text(`➖ ${index + 1}`, `cart_remove:${index}`)
               .text(`❌ ${index + 1}`, `cart_disable:${index}`).row();
    } else {
      keyboard.text(`🔄 Enable ${index + 1}`, `cart_enable:${index}`).row();
    }
  });
  
  // Add submit order button if there are active items
  const activeItems = session.cart.filter(item => !item.disabled);
  if (activeItems.length > 0) {
    keyboard.text('✅ Submit Order', 'submit_order').row();
  }
  
  keyboard.text('📂 Continue Shopping', 'show_categories')
           .text('🗑️ Clear Cart', 'clear_cart').row()
           .text('🔙 Main Menu', 'main_menu');
  
  const total = session.cart.filter(item => !item.disabled).length;
  message += `\n**Active Items: ${total}**`;
  
  await ctx.editMessageText(message, {
    reply_markup: keyboard,
    parse_mode: 'Markdown'
  });
}

// Cart Management
bot.callbackQuery(/cart_add:(\d+)/, async (ctx) => {
  const index = parseInt(ctx.match[1]);
  const session = getUserSession(ctx.from!.id);
  
  if (session.cart[index]) {
    session.cart[index].quantity += 1;
    await ctx.answerCallbackQuery(`✅ Increased quantity`);
    await showCart(ctx);
  }
});

bot.callbackQuery(/cart_remove:(\d+)/, async (ctx) => {
  const index = parseInt(ctx.match[1]);
  const session = getUserSession(ctx.from!.id);
  
  if (session.cart[index] && session.cart[index].quantity > 1) {
    session.cart[index].quantity -= 1;
    await ctx.answerCallbackQuery(`➖ Decreased quantity`);
  } else if (session.cart[index]) {
    session.cart[index].disabled = true;
    await ctx.answerCallbackQuery(`❌ Item disabled`);
  }
  await showCart(ctx);
});

bot.callbackQuery(/cart_disable:(\d+)/, async (ctx) => {
  const index = parseInt(ctx.match[1]);
  const session = getUserSession(ctx.from!.id);
  
  if (session.cart[index]) {
    session.cart[index].disabled = true;
    await ctx.answerCallbackQuery(`❌ Item disabled`);
    await showCart(ctx);
  }
});

bot.callbackQuery(/cart_enable:(\d+)/, async (ctx) => {
  const index = parseInt(ctx.match[1]);
  const session = getUserSession(ctx.from!.id);
  
  if (session.cart[index]) {
    session.cart[index].disabled = false;
    await ctx.answerCallbackQuery(`✅ Item enabled`);
    await showCart(ctx);
  }
});

// Main Menu Callbacks
bot.callbackQuery('show_categories', async (ctx) => {
  const session = getUserSession(ctx.from!.id);
  if (session.team) {
    await showCategories(ctx, session.team);
  }
});

bot.callbackQuery('main_menu', async (ctx) => {
  await ctx.editMessageText(
    '🏪 **KALI Easy Order - Main Menu**',
    {
      reply_markup: getMainMenuKeyboard(),
      parse_mode: 'Markdown'
    }
  );
});

// Text Message Handlers (Reply Keyboard)
bot.on('message:text', async (ctx) => {
  const session = getUserSession(ctx.from!.id);
  const text = ctx.message.text;
  
  switch (text) {
    case '📂 Categories':
      if (session.team) {
        await showCategories(ctx, session.team);
      } else {
        await ctx.reply('Please select a team first using /start');
      }
      break;
      
    case '🛒 Cart':
      await showCart(ctx);
      break;
      
    case '🔍 Search':
      await ctx.reply(
        'Use inline search: @yourbotname [search term]\n\nExample: @yourbotname pasta',
        { parse_mode: 'Markdown' }
      );
      break;
      
    case '🔄 Refresh':
      await fetchSheetData();
      await ctx.reply('✅ Data refreshed!');
      break;
      
    default:
      await ctx.reply(
        'Use the menu buttons or /start to begin ordering!',
        { parse_mode: 'Markdown' }
      );
  }
});

// Enhanced Inline Search (Team-scoped)
bot.inlineQuery(/.*/, async (ctx) => {
  const query = ctx.inlineQuery.query.trim();
  const userId = ctx.from!.id;
  const session = userSessions.get(userId);
  
  if (!session || !session.team) {
    return ctx.answerInlineQuery([{
      type: 'article',
      id: 'no_team',
      title: 'Please select a team first',
      description: 'Use /start to choose BAR or KITCHEN team',
      input_message_content: {
        message_text: 'Please use /start to select your team (BAR or KITCHEN) first!',
      }
    }]);
  }
  
  const teamItems = getItemsByTeam(session.team);
  const fuse = session.team === 'BAR' ? barFuse : kitchenFuse;
  
  if (!query) {
    // Show recent items from user's team
    const sampleResults = teamItems.slice(0, 8).map((item, index) => ({
      type: 'article' as const,
      id: `sample_${index}`,
      title: item.name,
      description: `From ${session.team} team`,
      input_message_content: {
        message_text: item.name,
      }
    }));
    
    return ctx.answerInlineQuery(sampleResults, { cache_time: 300 });
  }
  
  // Team-scoped search
  const searchResults = fuse.search(query);
  const results = searchResults.slice(0, 10).map((result, index) => ({
    type: 'article' as const,
    id: `item_${result.item.id}`,
    title: result.item.name,
    description: `${session.team} team`,
    input_message_content: {
      message_text: result.item.name,
    }
  }));
  
  if (results.length === 0) {
    return ctx.answerInlineQuery([{
      type: 'article',
      id: 'no_results',
      title: 'No items found',
      description: `No ${session.team} items found for "${query}"`,
      input_message_content: {
        message_text: `No items found in ${session.team} team for: "${query}"`,
      }
    }]);
  }
  
  return ctx.answerInlineQuery(results, { cache_time: 300 });
});

// Help Command
bot.command('help', async (ctx) => {
  await ctx.reply(
    '🏪 **KALI Easy Order Help**\n\n' +
    '**Getting Started:**\n' +
    '/start - Choose your team (BAR or KITCHEN)\n\n' +
    '**Navigation:**\n' +
    '📂 Categories - Browse items by category\n' +
    '🔍 Search - Use @botname [term] for inline search\n' +
    '🛒 Cart - View and manage your orders\n' +
    '🔄 Refresh - Update item data\n\n' +
    '**Ordering:**\n' +
    '• Select category → Choose item → Add to cart\n' +
    '• Modify quantities in cart\n' +
    '• Disable items instead of removing them\n\n' +
    'Team channels:\n' +
    '🍴 Kitchen: https://t.me/c/3049165819/5\n' +
    '🍹 Bar: https://t.me/c/3049165819/14',
    { parse_mode: 'Markdown' }
  );
});

// Initialize and Start
// Bot Error Handler
// Admin Orders Display
bot.callbackQuery('admin_orders', async (ctx) => {
  const session = getUserSession(ctx.from!.id);
  
  if (!session.isAdmin) {
    await ctx.answerCallbackQuery('Access denied. Admin only.');
    return;
  }
  
  await showAdminOrders(ctx);
});

async function showAdminOrders(ctx: any) {
  if (orders.length === 0) {
    await ctx.editMessageText(
      '📋 **Admin Orders View**\n\nNo orders found.',
      {
        reply_markup: new InlineKeyboard().text('🔙 Back to Start', 'back_to_start'),
        parse_mode: 'Markdown'
      }
    );
    return;
  }
  
  // Group orders by date
  const ordersByDate = orders.reduce((groups, order) => {
    if (!groups[order.date]) {
      groups[order.date] = [];
    }
    groups[order.date].push(order);
    return groups;
  }, {} as { [date: string]: Order[] });
  
  let message = '📋 **Admin Orders View**\n\n';
  const keyboard = new InlineKeyboard();
  
  // Display each date's orders
  Object.keys(ordersByDate).sort().forEach(date => {
    const dayOrders = ordersByDate[date];
    const totalItems = dayOrders.reduce((sum, order) => sum + order.items.length, 0);
    
    message += `📅 ${formatDate(new Date(date))} (${dayOrders.length} orders, ${totalItems} items)\n`;
    keyboard.text(`📅 ${date}`, `admin_date:${date}`).row();
  });
  
  keyboard.text('🔙 Back to Start', 'back_to_start');
  
  await ctx.editMessageText(message, {
    reply_markup: keyboard,
    parse_mode: 'Markdown'
  });
}

// Admin Date Orders View
bot.callbackQuery(/admin_date:(.+)/, async (ctx) => {
  const date = ctx.match[1];
  const session = getUserSession(ctx.from!.id);
  
  if (!session.isAdmin) {
    await ctx.answerCallbackQuery('Access denied. Admin only.');
    return;
  }
  
  const dayOrders = orders.filter(order => order.date === date);
  
  if (dayOrders.length === 0) {
    await ctx.answerCallbackQuery('No orders found for this date');
    return;
  }
  
  // Combine all items from all orders for this date
  const allItems: CartItem[] = [];
  dayOrders.forEach(order => {
    allItems.push(...order.items);
  });
  
  // Separate by team
  const kitchenItems = allItems.filter(item => item.item.team === 'KITCHEN');
  const barItems = allItems.filter(item => item.item.team === 'BAR');
  
  let message = `📅 ${formatDate(new Date(date))}\n\n`;
  
  // KITCHEN ITEMS
  if (kitchenItems.length > 0) {
    message += '🍴 **KITCHEN ITEMS**\n';
    const kitchenSuppliers = groupItemsBySupplier(kitchenItems);
    Object.keys(kitchenSuppliers).forEach(supplier => {
      message += `**${supplier}**\n`;
      kitchenSuppliers[supplier].forEach(item => {
        message += `• ${item.item.name} (${item.quantity}x)\n`;
      });
      message += '\n';
    });
  }
  
  // BAR ITEMS
  if (barItems.length > 0) {
    message += '🍹 **BAR ITEMS**\n';
    const barSuppliers = groupItemsBySupplier(barItems);
    Object.keys(barSuppliers).forEach(supplier => {
      message += `**${supplier}**\n`;
      barSuppliers[supplier].forEach(item => {
        message += `• ${item.item.name} (${item.quantity}x)\n`;
      });
      message += '\n';
    });
  }
  
  // Create supplier buttons
  const keyboard = new InlineKeyboard();
  const allSuppliers = [...new Set(allItems.map(item => item.item.supplier))];
  
  allSuppliers.forEach(supplier => {
    keyboard.text(`🏪 ${supplier}`, `admin_supplier:${date}:${supplier}`).row();
  });
  
  keyboard.text('🔙 Back to Orders', 'admin_orders');
  
  await ctx.editMessageText(message, {
    reply_markup: keyboard,
    parse_mode: 'Markdown'
  });
});

// Admin Supplier Management
bot.callbackQuery(/admin_supplier:(.+):(.+)/, async (ctx) => {
  const [date, supplier] = [ctx.match[1], ctx.match[2]];
  const session = getUserSession(ctx.from!.id);
  
  if (!session.isAdmin) {
    await ctx.answerCallbackQuery('Access denied. Admin only.');
    return;
  }
  
  const dayOrders = orders.filter(order => order.date === date);
  const supplierItems = dayOrders
    .flatMap(order => order.items)
    .filter(item => item.item.supplier === supplier);
  
  let message = `🏪 **${supplier}** - ${formatDate(new Date(date))}\n\n`;
  
  const keyboard = new InlineKeyboard();
  
  supplierItems.forEach((item, index) => {
    message += `${index + 1}. ${item.item.name} (${item.quantity}x)\n`;
    keyboard.text(`${index + 1}. ${item.item.name.substring(0, 20)}`, `admin_item:${date}:${supplier}:${item.item.id}`).row();
  });
  
  // Add send button
  await ctx.reply(message, {
    reply_markup: {
      keyboard: [[
        { text: '📤 Send to Supplier' }
      ]],
      resize_keyboard: true,
      one_time_keyboard: true
    },
    parse_mode: 'Markdown'
  });
  
  await ctx.editMessageText(
    message + '\nSelect items to manage:',
    {
      reply_markup: keyboard.text('🔙 Back to Date', `admin_date:${date}`),
      parse_mode: 'Markdown'
    }
  );
});

// Admin Item Management
bot.callbackQuery(/admin_item:(.+):(.+):(.+)/, async (ctx) => {
  const [date, supplier, itemId] = [ctx.match[1], ctx.match[2], ctx.match[3]];
  const session = getUserSession(ctx.from!.id);
  
  if (!session.isAdmin) {
    await ctx.answerCallbackQuery('Access denied. Admin only.');
    return;
  }
  
  const dayOrders = orders.filter(order => order.date === date);
  const item = dayOrders
    .flatMap(order => order.items)
    .find(item => item.item.id === itemId && item.item.supplier === supplier);
  
  if (!item) {
    await ctx.answerCallbackQuery('Item not found');
    return;
  }
  
  const keyboard = new InlineKeyboard()
    .text('➕', `admin_qty_plus:${date}:${supplier}:${itemId}`)
    .text('➖', `admin_qty_minus:${date}:${supplier}:${itemId}`)
    .text('❌', `admin_remove:${date}:${supplier}:${itemId}`)
    .text('📦', `admin_move:${date}:${supplier}:${itemId}`).row()
    .text('🔙 Back to Supplier', `admin_supplier:${date}:${supplier}`);
  
  await ctx.editMessageText(
    `**${item.item.name}**\n\nQuantity: ${item.quantity}\nSupplier: ${supplier}\n\nManage this item:`,
    {
      reply_markup: keyboard,
      parse_mode: 'Markdown'
    }
  );
});

// Handle "Send to Supplier" button
bot.hears('📤 Send to Supplier', async (ctx) => {
  await ctx.reply('Order sent to supplier! ✅', {
    reply_markup: { remove_keyboard: true }
  });
});

// Submit Order
bot.callbackQuery('submit_order', async (ctx) => {
  const session = getUserSession(ctx.from!.id);
  
  const activeItems = session.cart.filter(item => !item.disabled);
  if (activeItems.length === 0) {
    await ctx.answerCallbackQuery('No active items to submit!');
    return;
  }
  
  // Create new order
  const order: Order = {
    id: `order_${Date.now()}_${ctx.from!.id}`,
    userId: ctx.from!.id,
    date: new Date().toISOString().split('T')[0], // YYYY-MM-DD format
    team: session.team!,
    items: [...activeItems],
    status: 'pending'
  };
  
  // Add to orders list
  orders.push(order);
  
  // Create order summary
  const orderSummary = activeItems.map(item => 
    `• ${item.item.name} (${item.quantity}x)`
  ).join('\n');
  
  // Clear cart after submission
  session.cart = [];
  
  await ctx.editMessageText(
    `✅ **Order Submitted Successfully!**\n\n${orderSummary}\n\nYour order has been sent to the suppliers.`,
    {
      reply_markup: new InlineKeyboard().text('🔙 Back to Menu', 'main_menu'),
      parse_mode: 'Markdown'
    }
  );
  
  await ctx.answerCallbackQuery('Order submitted!');
});

// Back to start handler
bot.callbackQuery('back_to_start', async (ctx) => {
  await ctx.api.deleteMessage(ctx.chat!.id, ctx.callbackQuery!.message!.message_id);
  await ctx.api.sendMessage(ctx.chat!.id, '/start');
});

bot.catch((err) => {
  console.error('Bot error:', err);
  console.error('Error details:', {
    method: err.method,
    description: err.description,
    error_code: err.error_code
  });
});

async function initialize() {
  try {
    console.log('🏪 Starting KALI Easy Order Bot...');
    console.log('Environment check:', {
      hasBotToken: !!BOT_TOKEN
    });
    
    await fetchSheetData();
    
    // Refresh data every 30 minutes
    setInterval(fetchSheetData, 30 * 60 * 1000);
    
    console.log('Starting bot...');
    bot.start();
    console.log('✅ KALI Bot is running with team management and ordering system!');
  } catch (error) {
    console.error('❌ Failed to initialize bot:', error);
    process.exit(1);
  }
}

initialize();