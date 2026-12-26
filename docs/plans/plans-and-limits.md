# Plans, limits and orders

Everything here is decided in the admin panel. The website and both programs only show what is set there.

## How much somebody may use

There are two products, each with its own plans and prices: the **browser extension** and the **Windows app**. Three things are counted, for each
product on its own:

| Counted | One is |
|---|---|
| Text answers | An answer that came. A failed or refused one is given back |
| Image answers | The same, for a question with a picture |
| Listening | Seconds of sound that were turned into text, shown in minutes |

For each person and product the first of these decides:

1. Administrators have no limits.
2. **Free for everybody** is on for the product (Plans & Prices).
3. **No limits** was given to the person (Users, the person, Give extra).
4. A plan that was paid for and has not ended.
5. The free plan of the product, if it is published.
6. Nothing: the first question is refused.

Extras that were given to a person are added to the limits of 4 and 5. Limits of a free plan start anew after the number of days in the plan, counted from the day the
account was made. A paid plan is for a number of days and does not renew itself.

When something is used up, the server answers 402 with the code `allowance_used` and says when it starts anew.

## What people see in the programs

- **Always:** a line under the field for questions. On the free plan it says what is left, on a paid plan what is used and what is left. Pressing it opens **Usage** with all three
  counts and the day on which they start anew.
- **When something is used up:** the published plans with their prices, in the place of the answer. **Buy** opens the website at that plan. As soon as it is paid, the program
  notices it and asks the question again by itself. Nobody has to type it twice. When people pay you directly, the button says **Order**.

Without a published paid plan there is nothing to buy, and the program only says when the free answers start anew.

## Set prices

**Plans & Prices.** Each product starts with a free plan (20 text answers, 5 image answers and 15 minutes in 30 days), which works at once, and a draft for a paid plan. A draft is seen
only by administrators: enter your price and limits, then publish it. An empty limit means no limit. Changing a plan does not change what people have already
bought, because an order keeps a copy of the plan.

Below the plans is how people pay: the state of Razorpay, a switch for it, and the text for people who pay you directly. Who runs Party, the address for questions and
the days to ask for a refund are on their own page, [Website](website.md#what-only-you-can-enter).

## Paying on the website

[Razorpay](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) takes the money, by UPI, card or bank, in a window over the page. Party stores only the number of the payment.

1. Someone chooses a plan and presses **Pay**. The price comes from the order in your database, never from the browser.
2. They pay in the window. If they close it, the order waits under their account and can be paid later.
3. The backend checks the signature of the payment, asks Razorpay whether the money has arrived, and starts the plan. Nobody has to confirm anything.
4. If the browser is closed too early, the backend finds the payment by itself: within a minute during the first hour, then every hour for seven days.

The same plan again is added after the running one. A different plan for the same product replaces it at once, and what was left of it is lost. Nothing renews by itself.

**Two keys** go into `.env`, `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`, from the [dashboard](https://razorpay.com/docs/payments/dashboard/account-settings/api-keys/) under Account & Settings, API Keys. Start the backend again
after a change. The secret stays on the server. **Plans & Prices, Paying on the website** then shows whether Razorpay takes the keys, and the **Overview** says so too:

| Shown | Meaning |
|---|---|
| Not set up | No keys. People [pay you directly](#paying-you-directly) |
| Test mode | Keys beginning with `rzp_test_`. Everything works, no money moves, and the website says so |
| Takes real money | Keys beginning with `rzp_live_` |
| Razorpay refuses the keys | Nobody can pay. The keys are mistyped, or were replaced in the dashboard, where the old secret ends at once or after 24 hours. Put the current ones into `.env` |
| Razorpay does not answer as it should | Nobody can pay meanwhile. Often over after some minutes; [status.razorpay.com](https://status.razorpay.com/) tells more |

### Try it without money

With test keys, order a plan on the website and press **Pay**. The window asks for a mobile number first; use your own. Then either

- **Netbanking**, any bank that the window does not mark as facing issues: a page with the buttons **Success** and **Failure** opens. This is the quickest way.
- **Card** [4100 2800 0000 1007](https://razorpay.com/docs/payments/payments/test-card-details/), any CVV, any later date, and any 4 to 10 digits as the code.

`npm run test:payment` does the same by itself, in a browser that nobody sees and with a database of its own.

### Go live

1. Let Razorpay [check your business](https://razorpay.com/docs/payments/set-up.md) in the dashboard. It needs your documents and bank account, and the address of the website with its
   [pages](website.md#pages-in-your-name) About, Contact, Prices, Terms, Privacy and Refunds.
2. Make **live** keys and put them in the place of the test keys. Type them into `.env` yourself; a key that was in a chat or an email is no longer secret.
3. Begin with an empty database. Orders that were paid with test keys count as paid, and with live keys their receipts no longer say that it was a test.
4. Pay once with your own money, and send it back.

In production the backend does not start with test keys: anybody could pay with the published test cards. Razorpay takes payments only on [websites that are registered](https://razorpay.com/docs/payments/payment-gateway/web-integration/custom) with it.

### Send money back

In the [dashboard of Razorpay](https://razorpay.com/docs/payments/refunds): find the payment by its number, which is under **Orders**, and refund it. Its fee does not come back to you, and
payments older than six months cannot be refunded there. Then end the plan: **Users**, the person, **End now**. Party does not end it by itself.

## Paying you directly

Without keys, or with the switch turned off, an order works like this:

1. Someone chooses a plan. The order waits, and the website shows your text about how to pay.
2. The person pays you outside Party, for example by UPI.
3. You see the money in your account, open **Orders** and confirm, with the number of the payment as a reference. The plan starts at that moment.

Nothing checks such a payment for you: confirm only what has arrived.

## Help one person

**Users**, then the person, shows both products, what is used and when it will run out at this pace. From there you can give extra answers or minutes, lift the limits for some
days or for good, start a plan without an order, and take each of them back. **Customers** lists everybody who made an account with their use, so
that you see who is close to a limit. Every change is in the audit log.

**One account without limits**, given on the server and before that person has signed in for the first time:

```sh
docker exec quickassist-backend-1 python -m app.cli lift-limits --email somebody@example.com
```

It makes the account if there is none, and whoever signs in to that address with Google gets it. The [budgets](../release/costs.md) count for it like for everybody.

## What limits do not replace

The limits count answers, not money. The [budgets](../release/costs.md) stay above them: when the budget of everybody is used up, paying customers are refused as well.
**Raise the budget before you sell**, and set a limit at each AI provider.
