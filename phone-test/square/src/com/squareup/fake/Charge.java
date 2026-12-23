package com.squareup.fake;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;

/** Where another app's request arrives. Shows the payment screen on top, then passes its answer back, as Square does. */
public class Charge extends Activity {
    @Override protected void onCreate(Bundle s) {
        super.onCreate(s);
        if (s != null) return;
        Intent i = new Intent(this, Pay.class);
        i.putExtras(getIntent());
        startActivityForResult(i, 1);
    }

    @Override protected void onActivityResult(int q, int r, Intent d) {
        setResult(r, d);
        finish();
    }
}
