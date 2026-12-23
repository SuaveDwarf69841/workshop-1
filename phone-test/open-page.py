# Test copies only: lets the test run a line of script inside the app's page, whose own code is closed off.
import sys
p=sys.argv[1]; s=open(p,encoding='utf-8').read(); a='\n}\n</script>\n<!-- Seedling'
assert s.count(a)==1
open(p,'w',encoding='utf-8').write(s.replace(a,'\nwindow.__t=x=>eval(x);'+a))
